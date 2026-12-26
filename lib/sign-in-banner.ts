// "Разглеждаш свободно" on home, for visitors without an account. The server
// decides whether it's there, so it never pushes the page down after loading.
// That's why closing it is kept in a cookie as well as in localStorage.
import { hasSessionCookie } from "./session-cookie";

const DISMISSED = "signUpBannerDismissed";
const YEAR_S = 365 * 24 * 60 * 60;
const listeners = new Set<() => void>();
let dismissedNow = false;

/** On the server: nobody is signed in and nobody closed it. */
export const showSignInBanner = (cookies: { name: string; value: string }[]) =>
  !hasSessionCookie(cookies) && !cookies.some(({ name, value }) => name === DISMISSED && value === "true");

export function subscribeBanner(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** In the browser, which may know more: a page from before it was closed can come back. */
export function bannerDismissed(): boolean {
  try {
    return dismissedNow || localStorage.getItem(DISMISSED) === "true";
  } catch {
    return dismissedNow;
  }
}

export function dismissBanner() {
  dismissedNow = true;
  try {
    localStorage.setItem(DISMISSED, "true");
  } catch {
    // The cookie may still work
  }
  tellServer();
  listeners.forEach((listener) => listener());
}

/**
 * Repeats it on each visit: it was only in localStorage once, and Safari
 * drops a cookie written by a script after a week.
 */
export function keepBannerDismissed() {
  if (bannerDismissed()) tellServer();
}

function tellServer() {
  document.cookie = `${DISMISSED}=true; path=/; max-age=${YEAR_S}; samesite=lax`;
}
