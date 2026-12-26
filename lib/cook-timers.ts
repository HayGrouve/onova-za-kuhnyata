// Cooking timers as plain data. They end at a point in time, so they stay
// right while the tab sleeps, the page changes or the app is reloaded; the
// running list lives in components/cook/timer-store.ts.

export type CookTimer = {
  id: string;
  recipeId: string;
  recipeTitle: string;
  /** Index of the step it was started from; none from the overview. */
  step?: number;
  /** The phrase in the step that started it, e.g. "s4-t1"; manual timers have none. */
  sourceKey?: string;
  label: string;
  totalSeconds: number;
  status: "running" | "paused" | "done";
  /** Epoch ms when a running timer ends. */
  endsAt: number;
  /** Remaining ms while paused. */
  remainingMs: number;
  /** Epoch ms when the alarm of a finished timer gives up. */
  ringUntil?: number;
};

export type NewTimer = Pick<CookTimer, "recipeId" | "recipeTitle" | "step" | "sourceKey" | "label"> & {
  seconds: number;
};

export function remainingSeconds(timer: CookTimer, now: number): number {
  if (timer.status === "done") return 0;
  const ms = timer.status === "paused" ? timer.remainingMs : timer.endsAt - now;
  return Math.max(0, Math.ceil(ms / 1000));
}

export function startTimer(timers: CookTimer[], fresh: NewTimer, now: number, id: string): CookTimer[] {
  const { seconds, ...rest } = fresh;
  // Starting a step's timer again replaces the old one
  const others = timers.filter(
    (t) => !(fresh.sourceKey && t.sourceKey === fresh.sourceKey && t.recipeId === fresh.recipeId)
  );
  return [
    ...others,
    {
      ...rest,
      id,
      totalSeconds: seconds,
      status: "running",
      endsAt: now + seconds * 1000,
      remainingMs: seconds * 1000,
    },
  ];
}

const change = (timers: CookTimer[], id: string, to: (t: CookTimer) => CookTimer) =>
  timers.map((t) => (t.id === id ? to(t) : t));

export const pauseTimer = (timers: CookTimer[], id: string, now: number) =>
  change(timers, id, (t) =>
    t.status === "running" ? { ...t, status: "paused", remainingMs: Math.max(0, t.endsAt - now) } : t
  );

export const resumeTimer = (timers: CookTimer[], id: string, now: number) =>
  change(timers, id, (t) =>
    t.status === "paused" ? { ...t, status: "running", endsAt: now + t.remainingMs } : t
  );

const MINUTE = 60_000;

export const addMinuteTo = (timers: CookTimer[], id: string, now: number) =>
  change(timers, id, (t) => {
    if (t.status === "done") return { ...t, status: "running", endsAt: now + MINUTE, remainingMs: MINUTE };
    if (t.status === "paused") return { ...t, remainingMs: t.remainingMs + MINUTE };
    return { ...t, endsAt: t.endsAt + MINUTE };
  });

/** From one ring of the alarm to the next. */
export const RING_EVERY_MS = 4_000;
/** A forgotten phone doesn't ring for ever. */
const RING_FOR_MS = 2 * MINUTE;

/**
 * Counted from the end of the timer, not from when we noticed: if it ran out
 * long ago (app closed, phone asleep), whoever opens the app is already
 * looking at it, so one ring is enough.
 */
const ringUntil = (timer: CookTimer, now: number) =>
  Math.max(timer.endsAt + RING_FOR_MS, now + RING_EVERY_MS);

/** Whether the alarm should be going: something finished and nobody dealt with it. */
export function isRinging(timers: CookTimer[], now: number): boolean {
  return timers.some((t) => t.status === "done" && now < (t.ringUntil ?? 0));
}

/** Marks the timers that ran out, and says which ones to announce. */
export function finishDue(timers: CookTimer[], now: number) {
  const due = timers.filter((t) => t.status === "running" && t.endsAt <= now);
  if (due.length === 0) return { timers, due };
  return {
    timers: timers.map((t): CookTimer => 
      due.includes(t) ? { ...t, status: "done", remainingMs: 0, ringUntil: ringUntil(t, now) } : t
    ),
    due,
  };
}

/** The one to show when there's room for one: rung first, then the next to ring. */
export function mostUrgent(timers: CookTimer[]): CookTimer | undefined {
  const rank = { done: 0, running: 1, paused: 2 };
  return [...timers].sort((a, b) => rank[a.status] - rank[b.status] || a.endsAt - b.endsAt)[0];
}

/** Rung this long ago, nobody is waiting for it any more. */
const FORGOTTEN_MS = 6 * 60 * MINUTE;

/** Reads back what was stored, leaving out anything damaged or long over. */
export function parseTimers(stored: string | null, now: number): CookTimer[] {
  if (!stored) return [];
  let list: unknown;
  try {
    list = JSON.parse(stored);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list.filter((t): t is CookTimer => {
    if (!t || typeof t !== "object") return false;
    const ok =
      [t.id, t.recipeId, t.recipeTitle, t.label].every((s) => typeof s === "string") &&
      [t.totalSeconds, t.endsAt, t.remainingMs].every(Number.isFinite) &&
      ["running", "paused", "done"].includes(t.status);
    return ok && (t.status === "paused" || now - t.endsAt < FORGOTTEN_MS);
  });
}

/** Where a timer was started: its step in cook mode. */
export function timerHref(timer: Pick<CookTimer, "recipeId" | "step">): string {
  const step = timer.step === undefined ? "" : `?step=${timer.step + 1}`;
  return `/recipe/${encodeURIComponent(timer.recipeId)}/cook${step}`;
}
