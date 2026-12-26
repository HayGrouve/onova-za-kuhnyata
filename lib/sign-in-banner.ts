// Closing "Разглеждаш свободно", the line on home for visitors without an
// account. The server puts it in the page, so it doesn't push the rest down
// after loading; whether it was closed only this browser knows.
const DISMISSED = "signUpBannerDismissed";
const listeners = new Set<() => void>();
let dismissedNow = false;

/**
 * Goes inside the banner's HTML and hides it before it's first painted, if it
 * was closed on an earlier visit. React takes it off the page afterwards.
 */
export const HIDE_IF_DISMISSED = `try{if(localStorage.getItem("${DISMISSED}")==="true")document.currentScript.parentElement.hidden=true}catch{}`;

export function subscribeBanner(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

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
    // Can't remember it, so it's closed until the next load
  }
  listeners.forEach((listener) => listener());
}
