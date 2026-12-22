// Installing Кухнята as an app: what this browser can do right now, shared by
// the footer button and the line on home after the first saved recipe.

/** Chrome's install prompt event; not in the DOM typings yet. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

/** "ios" shows how to do it by hand; "prompt" opens the browser's own dialog. */
export type InstallWay = "ios" | "prompt" | null;

const OFFER = "installOffer";
const listeners = new Set<() => void>();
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

/**
 * Call after a recipe is saved: now there's something worth coming back to.
 * Home shows the offer next time, once per device, until it's answered.
 */
export function offerInstallLater() {
  write((before) => before ?? "pending");
}

/** Installed or not now: either way, don't ask again. */
export function answerInstallOffer() {
  write(() => "done");
}

/** Whether to show the offer: a recipe was saved here and installing is possible. */
export function installOffered(): boolean {
  try {
    return localStorage.getItem(OFFER) === "pending" && installWay() !== null;
  } catch {
    return false;
  }
}

function write(next: (before: string | null) => string) {
  try {
    localStorage.setItem(OFFER, next(localStorage.getItem(OFFER)));
  } catch {
    // Can't remember it, so it's never offered
  }
  listeners.forEach((listener) => listener());
}
