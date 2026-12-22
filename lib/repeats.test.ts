import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createOfflineStore } from "./offline-list";
import { createRepeatGuard } from "./repeats";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test("a double tap adds a recipe to the list once, a later one adds it again", () => {
  const store = createOfflineStore(null);
  const isNewTap = createRepeatGuard();
  let n = 0;
  const tap = () => {
    if (!isNewTap()) return;
    n++;
    store.add("ana", [{ id: `${n}`, kind: "add", clientId: `${n}`, ingredient: "500 г брашно", at: Date.now() }]);
  };
  const added = () => store.read().waiting?.changes.length;

  tap();
  tap();
  vi.advanceTimersByTime(900);
  tap();
  expect(added()).toBe(1);
  vi.advanceTimersByTime(200);
  tap();
  expect(added()).toBe(2);
});
