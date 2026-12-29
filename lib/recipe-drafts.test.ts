import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createDraftStore, sameFields, type DraftFields, type RecipeDraft } from "./recipe-drafts";

const DAY = 24 * 60 * 60 * 1000;
const fields = (title: string): DraftFields => ({
  title, description: "", ingredients: ["2 домата", ""], steps: [""], tags: [], isPublic: true,
});
const fresh = (draftId: string, title = draftId): Omit<RecipeDraft, "savedAt"> => ({ draftId, fields: fields(title) });
const edit = (recipeId: string, title = recipeId): Omit<RecipeDraft, "savedAt"> => ({
  draftId: "x", recipeId, baseVersion: 5, fields: fields(title),
});

function device() {
  const map = new Map<string, string>();
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
  return { map, storage, store: createDraftStore(() => storage) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-28T10:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("drafts on the device", () => {
  test("a new recipe and an edited one are kept apart, the last new one first", () => {
    const { store } = device();
    store.keep("ani", fresh("a"));
    vi.advanceTimersByTime(1000);
    store.keep("ani", fresh("b"));
    store.keep("ani", edit("r1"));
    store.keep("ani", edit("r1", "Поправена"));
    expect(store.ofNew("ani").map((d) => d.draftId)).toEqual(["b", "a"]);
    expect(store.ofRecipe("ani", "r1")).toMatchObject({ baseVersion: 5, fields: { title: "Поправена" } });
    expect(store.ofRecipe("ani", "r2")).toBeUndefined();
  });

  test("a saved or discarded one goes, and nothing is left when it was the last", () => {
    const { store, map } = device();
    store.keep("ani", fresh("a"));
    store.keep("ani", edit("r1"));
    store.forget("ani", fresh("a"));
    expect(store.ofNew("ani")).toEqual([]);
    expect(store.ofRecipe("ani", "r1")).toBeDefined();
    store.forget("ani", edit("r1"));
    expect(map.size).toBe(0);
  });

  test("a draft goes seven days after its last change", () => {
    const { store, map } = device();
    store.keep("ani", fresh("old"));
    vi.advanceTimersByTime(4 * DAY);
    store.keep("ani", fresh("a"));
    vi.advanceTimersByTime(3 * DAY - 1);
    expect(store.ofNew("ani").map((d) => d.draftId)).toEqual(["a", "old"]);
    vi.advanceTimersByTime(1);
    expect(store.ofNew("ani").map((d) => d.draftId)).toEqual(["a"]);
    // Off the device too, not only out of sight
    store.sweep(() => false);
    expect([...map.values()].join()).not.toContain("old");
    vi.advanceTimersByTime(4 * DAY);
    store.sweep(() => false);
    expect(map.size).toBe(0);
  });

  test("opening a draft again doesn't keep it for longer", () => {
    const { store } = device();
    store.keep("ani", edit("r1"));
    const { savedAt } = store.ofRecipe("ani", "r1")!;
    vi.advanceTimersByTime(DAY);
    store.keep("ani", edit("r1"));
    expect(store.ofRecipe("ani", "r1")!.savedAt).toBe(savedAt);
    store.keep("ani", { ...edit("r1"), photoRemoved: true });
    expect(store.ofRecipe("ani", "r1")!.savedAt).toBe(savedAt + DAY);
  });

  test("nobody sees another person's drafts, and theirs go when the owner has left", () => {
    const { store, map } = device();
    store.keep("ani", fresh("a"));
    expect(store.ofNew("boris")).toEqual([]);
    store.forget("boris", fresh("a"));
    store.sweep((owner) => owner !== "ani");
    expect(store.ofNew("ani")).toHaveLength(1);
    store.sweep((owner) => owner !== "boris");
    expect(map.size).toBe(0);

    store.keep("ani", fresh("a"));
    store.keep("boris", fresh("b"));
    expect(store.ofNew("ani")).toEqual([]);
    expect(store.ofNew("boris").map((d) => d.draftId)).toEqual(["b"]);
  });

  test("a full or blocked storage is no reason to stop", () => {
    const { storage, map } = device();
    const full = createDraftStore(() => ({
      ...storage,
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    }));
    expect(full.keep("ani", fresh("a"))).toBe(false);
    expect(full.ofNew("ani")).toEqual([]);

    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    for (const store of [createDraftStore(blocked), createDraftStore(() => null)]) {
      expect(store.keep("ani", fresh("a"))).toBe(false);
      expect(store.ofNew("ani")).toEqual([]);
      expect(store.ofRecipe("ani", "r1")).toBeUndefined();
      expect(() => {
        store.forget("ani", fresh("a"));
        store.sweep(() => true);
        store.clear();
      }).not.toThrow();
    }
    expect(map.size).toBe(0);
  });

  test("what can't be read is dropped", () => {
    const { store, map } = device();
    store.keep("ani", fresh("a"));
    const [key] = map.keys();
    const saved = JSON.parse(map.get(key)!);
    saved.drafts["new:b"] = { draftId: "b", savedAt: Date.now(), fields: { title: 5 } };
    saved.drafts["new:c"] = null;
    map.set(key, JSON.stringify(saved));
    expect(store.ofNew("ani").map((d) => d.draftId)).toEqual(["a"]);
    map.set(key, "{broken");
    expect(store.ofNew("ani")).toEqual([]);
    store.sweep(() => false);
    expect(map.size).toBe(0);
  });
});

test("typing something and taking it back is no change", () => {
  const saved: DraftFields = { ...fields("Супа"), cookingTime: 30, tags: ["Lunch", "Vegan"], difficulty: null };
  const typed: DraftFields = {
    ...fields("Супа "), ingredients: ["2 домата ", "", " "], steps: [], cookingTime: "30", tags: ["Vegan", "Lunch"], calories: "",
  };
  expect(sameFields(saved, typed)).toBe(true);
  expect(sameFields(saved, { ...typed, cookingTime: "31" })).toBe(false);
  expect(sameFields(saved, { ...typed, isPublic: false })).toBe(false);
});
