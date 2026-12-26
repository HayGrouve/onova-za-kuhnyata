// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from "vitest";

/** A browser with these things saved, or one that refuses to save. */
async function browser(saved: Record<string, string> | null) {
  const refuse = () => {
    throw new Error("SecurityError");
  };
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => (saved ? (saved[key] ?? null) : refuse()),
    setItem: (key: string, value: string) => {
      if (!saved) refuse();
      else saved[key] = value;
    },
  });
  const element = { hidden: false };
  vi.stubGlobal("document", { currentScript: { parentElement: element } });
  const banner = await import("./sign-in-banner");
  /** What the script in the HTML does when the page loads */
  const hiddenOnLoad = () => {
    element.hidden = false;
    new Function(banner.HIDE_IF_DISMISSED)();
    return element.hidden;
  };
  return { ...banner, hiddenOnLoad };
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

test("closing it hides it now and before the next page is painted", async () => {
  const { bannerDismissed, dismissBanner, hiddenOnLoad, subscribeBanner } = await browser({});
  const listener = vi.fn();
  subscribeBanner(listener);
  expect([bannerDismissed(), hiddenOnLoad()]).toEqual([false, false]);
  dismissBanner();
  expect(listener).toHaveBeenCalledOnce();
  expect([bannerDismissed(), hiddenOnLoad()]).toEqual([true, true]);
});

test("one closed long ago stays closed", async () => {
  const { bannerDismissed, hiddenOnLoad } = await browser({ signUpBannerDismissed: "true" });
  expect([bannerDismissed(), hiddenOnLoad()]).toEqual([true, true]);
});

test("a browser that refuses to save shows it, and can still close it", async () => {
  const { bannerDismissed, dismissBanner, hiddenOnLoad } = await browser(null);
  expect([bannerDismissed(), hiddenOnLoad()]).toEqual([false, false]);
  dismissBanner();
  expect(bannerDismissed()).toBe(true);
});
