// What a finished timer does: beeps, vibration and a system notification.
import type { CookTimer } from "@/lib/cook-timers";

let audioContext: AudioContext | null = null;

function unlockAudio() {
  if (typeof window === "undefined") return;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  audioContext ??= new Ctor();
  if (audioContext.state === "suspended") void audioContext.resume();
}

function beep() {
  if (!audioContext) unlockAudio();
  const ctx = audioContext;
  if (!ctx) return;
  const start = ctx.currentTime + 0.05;
  // Two groups of three short beeps
  for (let i = 0; i < 6; i++) {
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
  unlockAudio();
  if (askToNotify) requestNotificationPermission();
}

export function ring(timer: CookTimer) {
  beep();
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  void notify(`${timer.label}: готово`, timer.recipeTitle);
}
