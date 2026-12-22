// Installing Кухнята as an app: what this browser can do right now, shared by
// the footer button and the offer after the first saved recipe (UserSync).

/** Chrome's install prompt event; not in the DOM typings yet. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

/** "ios" shows how to do it by hand; "prompt" opens the browser's own dialog. */
export type InstallWay = "ios" | "prompt" | null;

const OFFERED = "installOffered";
const listeners = new Set<() => void>();
const offerListeners = new Set<() => void>();
let prompt: BeforeInstallPromptEvent | null = null;

function setPrompt(next: BeforeInstallPromptEvent | null) {
  prompt = next;
  listeners.forEach((listener) => listener());
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    setPrompt(event as BeforeInstallPromptEvent);
  });
  window.addEventListener("appinstalled", () => setPrompt(null));
}

export function subscribeInstall(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function installWay(): InstallWay {
  if (window.matchMedia("(display-mode: standalone)").matches) return null;
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return "ios";
  return prompt ? "prompt" : null;
}

/** Opens the browser's dialog. It works once, so whatever led here goes away. */
export function install() {
  void prompt?.prompt();
  setPrompt(null);
}

/** Call after a recipe is saved: now there's something worth coming back to. */
export function offerInstallSoon() {
  offerListeners.forEach((listener) => listener());
}

/**
 * Runs `show` after a save, once per device and only when installing is
 * possible here. Waits a little, so the saved recipe is seen first.
 */
export function onInstallOffer(show: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listener = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!installWay()) return;
      try {
        if (localStorage.getItem(OFFERED)) return;
        localStorage.setItem(OFFERED, "1");
      } catch {
        // Can't remember that it was asked, so don't ask
        return;
      }
      show();
    }, 2500);
  };
  offerListeners.add(listener);
  return () => {
    clearTimeout(timer);
    offerListeners.delete(listener);
  };
}
