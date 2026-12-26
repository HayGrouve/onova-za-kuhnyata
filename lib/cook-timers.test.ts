import { describe, expect, test } from "vitest";
import {
  addMinuteTo, finishDue, isRinging, mostUrgent, parseTimers, pauseTimer, remainingSeconds, resumeTimer, startTimer, timerHref,
  RING_EVERY_MS, type CookTimer,
} from "./cook-timers";

const T0 = 1_800_000_000_000;
const start = (timers: CookTimer[], seconds: number, extra: Partial<CookTimer> = {}, id = "a") =>
  startTimer(timers, { recipeId: "r1", recipeTitle: "Мусака", label: "Печи · стъпка 3", step: 2, seconds, ...extra }, T0, id);

describe("a timer", () => {
  test("counts by the clock, so leaving the page doesn't stop it", () => {
    const stored = JSON.stringify(start([], 600));
    // Reloaded four minutes later
    const [timer] = parseTimers(stored, T0 + 240_000);
    expect(remainingSeconds(timer, T0 + 240_000)).toBe(360);
    // and still rings if it ran out in the meantime
    expect(finishDue([timer], T0 + 700_000).due).toHaveLength(1);
  });

  test("pauses, resumes and gets another minute", () => {
    let timers = pauseTimer(start([], 600), "a", T0 + 100_000);
    expect(remainingSeconds(timers[0], T0 + 9_000_000)).toBe(500);
    timers = addMinuteTo(timers, "a", T0);
    timers = resumeTimer(timers, "a", T0 + 1_000_000);
    expect(remainingSeconds(timers[0], T0 + 1_000_000)).toBe(560);
    timers = finishDue(timers, T0 + 2_000_000).timers;
    expect(timers[0].status).toBe("done");
    timers = addMinuteTo(timers, "a", T0 + 2_000_000);
    expect(remainingSeconds(timers[0], T0 + 2_000_000)).toBe(60);
  });

  test("rings once", () => {
    const first = finishDue(start([], 10), T0 + 10_000);
    expect(first.due).toHaveLength(1);
    expect(finishDue(first.timers, T0 + 11_000).due).toHaveLength(0);
  });

  test("replaces the same step's timer, but not another recipe's", () => {
    let timers = start([], 60, { sourceKey: "s2-t0" });
    timers = start(timers, 90, { sourceKey: "s2-t0" }, "b");
    timers = start(timers, 30, { sourceKey: "s2-t0", recipeId: "r2" }, "c");
    expect(timers.map((t) => t.id)).toEqual(["b", "c"]);
  });

  test("leads back to its step", () => {
    expect(timerHref({ recipeId: "r1", step: 2 })).toBe("/recipe/r1/cook?step=3");
    expect(timerHref({ recipeId: "r1" })).toBe("/recipe/r1/cook");
  });
});

describe("the alarm", () => {
  const finished = (now: number) => finishDue(start([], 10), now).timers;
  const END = T0 + 10_000;

  test("rings on until the timer is dealt with", () => {
    expect(isRinging(start([], 10), T0 + 9_000)).toBe(false);
    const timers = finished(END + 400);
    expect(isRinging(timers, END + 400)).toBe(true);
    expect(isRinging(timers, END + 60_000)).toBe(true);
    // Another one counting down changes nothing
    expect(isRinging([...timers, ...start([], 600, {}, "b")], END + 60_000)).toBe(true);
    expect(isRinging([], END + 60_000)).toBe(false);
  });

  test("another minute stops it, until that one is over", () => {
    const timers = addMinuteTo(finished(END), "a", END + 5_000);
    expect(isRinging(timers, END + 5_000)).toBe(false);
    expect(isRinging(finishDue(timers, END + 65_000).timers, END + 170_000)).toBe(true);
  });

  test("gives up after two minutes", () => {
    const timers = finished(END);
    expect(isRinging(timers, END + 119_000)).toBe(true);
    expect(isRinging(timers, END + 120_000)).toBe(false);
  });

  test("goes on after a reload", () => {
    const stored = JSON.stringify(finished(END));
    expect(isRinging(parseTimers(stored, END + 30_000), END + 30_000)).toBe(true);
    expect(isRinging(parseTimers(stored, END + 130_000), END + 130_000)).toBe(false);
  });

  test("rings just once for a timer that ran out long before the app was opened", () => {
    const opened = END + 3_600_000;
    const timers = finished(opened);
    expect(isRinging(timers, opened)).toBe(true);
    expect(isRinging(timers, opened + RING_EVERY_MS)).toBe(false);
  });

  test("a timer finished by an older version stays quiet", () => {
    const [timer] = finished(END);
    expect(isRinging([{ ...timer, ringUntil: undefined }], END)).toBe(false);
  });
});

test("shows the most urgent one", () => {
  let timers = start([], 600, {}, "later");
  timers = start(timers, 60, {}, "soon");
  expect(mostUrgent(timers)?.id).toBe("soon");
  timers = finishDue(start(timers, 1, {}, "rung"), T0 + 2_000).timers;
  expect(mostUrgent(timers)?.id).toBe("rung");
  expect(mostUrgent([])).toBeUndefined();
});

test("damaged or long finished timers aren't brought back", () => {
  for (const stored of [null, "", "{", "{}", '[null,1,{"id":"x"}]']) expect(parseTimers(stored, T0)).toEqual([]);
  expect(parseTimers(JSON.stringify(start([], 60)), T0 + 24 * 3_600_000)).toEqual([]);
  expect(parseTimers(JSON.stringify(pauseTimer(start([], 60), "a", T0)), T0 + 24 * 3_600_000)).toHaveLength(1);
});
