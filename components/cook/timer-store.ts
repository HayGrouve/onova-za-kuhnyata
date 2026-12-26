"use client";

// The running timers, shared by cook mode and the bar on every other page.
// Kept in localStorage: they outlive leaving the recipe, reloading, and the
// phone closing the app in the background.
import { useSyncExternalStore } from "react";
import {
  addMinuteTo,
  finishDue,
  isRinging,
  parseTimers,
  pauseTimer,
  resumeTimer,
  startTimer,
  type CookTimer,
  type NewTimer,
} from "@/lib/cook-timers";
import { announce, silenceAlarm, soundAlarm, unlockAlarm, unlockOnTouch } from "./alarm";

const KEY = "cookTimers";

type Snapshot = { timers: CookTimer[]; now: number };

const EMPTY: Snapshot = { timers: [], now: 0 };
let snapshot = EMPTY;
let loaded = false;
let interval: number | undefined;
const listeners = new Set<() => void>();

function readStored(): CookTimer[] {
  try {
    return parseTimers(localStorage.getItem(KEY), Date.now());
  } catch {
    return [];
  }
}

function getSnapshot(): Snapshot {
  if (!loaded) {
    loaded = true;
    const timers = readStored();
    if (timers.length > 0) snapshot = { timers, now: Date.now() };
  }
  return snapshot;
}

function publish(timers: CookTimer[], now = Date.now()) {
  snapshot = { timers, now };
  const watched = listeners.size > 0;
  const ringing = watched && isRinging(timers, now);
  if (ringing) soundAlarm();
  else silenceAlarm();
  unlockOnTouch(watched && timers.length > 0);
  // Tick only while something is counting down or ringing and somebody is looking
  const ticking = ringing || (watched && timers.some((t) => t.status === "running"));
  if (ticking && interval === undefined) interval = window.setInterval(tick, 500);
  if (!ticking && interval !== undefined) {
    window.clearInterval(interval);
    interval = undefined;
  }
  listeners.forEach((listener) => listener());
}

function save(timers: CookTimer[]) {
  try {
    if (timers.length > 0) localStorage.setItem(KEY, JSON.stringify(timers));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage disabled: the timers last as long as the page
  }
  publish(timers);
}

function tick() {
  const now = Date.now();
  const { timers, due } = finishDue(snapshot.timers, now);
  if (due.length === 0) {
    if (interval !== undefined) publish(timers, now);
    return;
  }
  // Another tab may have announced these already
  const announced = new Set(readStored().filter((t) => t.status === "done").map((t) => t.id));
  save(timers);
  due.filter((t) => !announced.has(t.id)).forEach(announce);
}

function onStorage(event: StorageEvent) {
  if (event.key === KEY || event.key === null) publish(readStored());
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    window.addEventListener("storage", onStorage);
    // Background tabs throttle intervals; catch up as soon as we're visible
    document.addEventListener("visibilitychange", tick);
  }
  listeners.add(listener);
  if (listeners.size === 1) publish(getSnapshot().timers);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.removeEventListener("storage", onStorage);
    document.removeEventListener("visibilitychange", tick);
    window.clearInterval(interval);
    interval = undefined;
    silenceAlarm();
    unlockOnTouch(false);
  };
}

/** Called from a tap, which is when browsers let us ask for sound and notifications. */
export const cookTimers = {
  start(timer: NewTimer) {
    unlockAlarm({ askToNotify: true });
    const now = Date.now();
    save(startTimer(getSnapshot().timers, timer, now, `${now}-${Math.random().toString(36).slice(2, 7)}`));
  },
  pause: (id: string) => save(pauseTimer(getSnapshot().timers, id, Date.now())),
  resume(id: string) {
    unlockAlarm();
    save(resumeTimer(getSnapshot().timers, id, Date.now()));
  },
  addMinute(id: string) {
    unlockAlarm();
    save(addMinuteTo(getSnapshot().timers, id, Date.now()));
  },
  dismiss: (id: string) => save(getSnapshot().timers.filter((t) => t.id !== id)),
  clear: () => save([]),
};

export function useCookTimers(): Snapshot {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);
}
