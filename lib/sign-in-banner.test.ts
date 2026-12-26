import { afterEach, beforeEach, expect, test, vi } from "vitest";

const cookies = (...pairs: string[]) =>
  pairs.map((pair) => ({ name: pair.slice(0, pair.indexOf("=")), value: pair.slice(pair.indexOf("=") + 1) }));

/** A browser with these things saved; `written` is the last cookie a script set. */
async function browser(saved: Record<string, string> = {}, localStorageWorks = true) {
  const page = { cookie: "" };
  vi.stubGlobal("document", page);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => {
      if (!localStorageWorks) throw new Error("SecurityError");
      return saved[key] ?? null;
    },
    setItem: (key: string, value: string) => {
      if (!localStorageWorks) throw new Error("SecurityError");
      saved[key] = value;
    },
  });
  return { banner: await import("./sign-in-banner"), written: () => cookies(page.cookie.split(";")[0]) };
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

test("the server shows it only to signed-out visitors who haven't closed it", async () => {
  const { showSignInBanner } = await import("./sign-in-banner");
  expect(showSignInBanner([])).toBe(true);
  expect(showSignInBanner(cookies("__client_uat=0", "theme=dark"))).toBe(true);
  expect(showSignInBanner(cookies("__client_uat=1797900000"))).toBe(false);
  expect(showSignInBanner(cookies("signUpBannerDismissed=true"))).toBe(false);
});

test("closing it hides it now and on the server's next page", async () => {
  const { banner, written } = await browser();
  const listener = vi.fn();
  banner.subscribeBanner(listener);
  expect(banner.bannerDismissed()).toBe(false);
  banner.dismissBanner();
  expect(listener).toHaveBeenCalledOnce();
  expect(banner.bannerDismissed()).toBe(true);
  expect(banner.showSignInBanner(written())).toBe(false);
});

test("one closed before the cookie existed is carried over", async () => {
  const { banner, written } = await browser({ signUpBannerDismissed: "true" });
  banner.keepBannerDismissed();
  expect(banner.showSignInBanner(written())).toBe(false);
});

test("nothing is written for someone who hasn't closed it", async () => {
  const { banner, written } = await browser();
  banner.keepBannerDismissed();
  expect(banner.showSignInBanner(written())).toBe(true);
});

test("it can be closed when the browser refuses localStorage", async () => {
  const { banner } = await browser({}, false);
  expect(banner.bannerDismissed()).toBe(false);
  banner.dismissBanner();
  expect(banner.bannerDismissed()).toBe(true);
});
