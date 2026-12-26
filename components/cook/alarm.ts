// What a finished timer does: beeps and vibration until somebody deals with
// it, and one system notification.
import { RING_EVERY_MS, type CookTimer } from "@/lib/cook-timers";

let audioContext: AudioContext | null = null;
let beeps: OscillatorNode[] = [];
/** The alarm should be going, as far as this tab knows. */
let wanted = false;
/** This tab has rung, or asked to, and waits for the next time. */
let resting = false;
/** Ends the wait after a ring of this tab. */
let endRest: (() => void) | null = null;

const isAudible = () => audioContext?.state === "running";

/** Resolves once there is sound, which without a touch may be never. */
async function unlockAudio() {
  if (typeof window === "undefined") return;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  audioContext ??= new Ctor();
  if (!isAudible()) await audioContext.resume().catch(() => undefined);
}

async function beep() {
  const asked = Date.now();
  if (!isAudible()) await unlockAudio();
  const ctx = audioContext;
  // Beeps that waited for a touch would all sound at once, when it comes
  if (!ctx || !isAudible() || !wanted || Date.now() - asked > 1000) return;
  const start = ctx.currentTime + 0.05;
  // Two groups of three short beeps
  beeps = Array.from({ length: 6 }, (_, i) => {
    const t = start + i * 0.22 + (i >= 3 ? 0.4 : 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.16);
    return osc;
  });
}

async function ringOnce() {
  if (!wanted) return;
  void beep();
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  await new Promise<void>((resolve) => {
    endRest = resolve;
    setTimeout(resolve, RING_EVERY_MS);
  });
  endRest = null;
}

/**
 * Rings, unless the last ring was a moment ago. Safe to call on every tick.
 * The lock is held until the next ring is due, so of all open tabs one rings,
 * and another takes over when that one is closed.
 */
export async function soundAlarm() {
  wanted = true;
  if (resting) return;
  // Never touched, so the browser lets it neither beep nor shake: leave the
  // turn to a tab that can. Some browsers do allow sound; try that once.
  if (!isAudible() && navigator.userActivation?.hasBeenActive === false) {
    if (!audioContext) void unlockAudio();
    return;
  }
  resting = true;
  try {
    if (navigator.locks) {
      await navigator.locks
        .request("cookTimersAlarm", { ifAvailable: true }, (lock) => (lock ? ringOnce() : undefined))
        // Two tabs ringing are better than none
        .catch(ringOnce);
    } else {
      await ringOnce();
    }
  } finally {
    resting = false;
  }
}

/** Stops at once, in the middle of a ring too. */
export function silenceAlarm() {
  if (!wanted) return;
  wanted = false;
  beeps.forEach((osc) => osc.stop());
  beeps = [];
  // Only after a ring of our own: browsers complain about a tab nobody touched
  if (!endRest) return;
  navigator.vibrate?.(0);
  // The next timer may be due right away
  endRest();
}

// A finger counts as a touch when it's lifted, a mouse when it's pressed
const TOUCHES = ["pointerdown", "pointerup", "keydown"] as const;
let waitingForTouch = false;

async function onTouch() {
  await unlockAudio();
  if (isAudible()) unlockOnTouch(false);
}

/**
 * After a reload the page is silent until it's touched, wherever that is.
 * Also after the system has suspended the sound, e.g. for a call.
 */
export function unlockOnTouch(on: boolean) {
  const wait = on && !isAudible();
  if (wait === waitingForTouch) return;
  waitingForTouch = wait;
  for (const type of TOUCHES) {
    if (wait) window.addEventListener(type, onTouch, true);
    else window.removeEventListener(type, onTouch, true);
  }
}

function requestNotificationPermission() {
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "default") {
    void Notification.requestPermission().catch(() => undefined);
  }
}

async function notify(title: string, body: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    // Android Chrome only allows notifications through a service worker.
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification(title, { body, tag: title });
      return;
    }
    new Notification(title, { body, tag: title });
  } catch {
    // Notifications are a bonus; the bar and the beep still fire.
  }
}

/** Must be called from a user gesture once, so browsers allow sound later. */
export function unlockAlarm({ askToNotify = false } = {}) {
  void unlockAudio();
  if (askToNotify) requestNotificationPermission();
}

/** Once for each timer, however long it rings. */
export function announce(timer: CookTimer) {
  void notify(`${timer.label}: готово`, timer.recipeTitle);
}
