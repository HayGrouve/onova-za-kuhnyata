import { describe, expect, test } from "vitest";
import {
  applyChanges,
  createOfflineStore,
  savedListFor,
  sessionMark,
  type Change,
  type ServerItem,
} from "./offline-list";

const row = (id: string, ingredient: string, more: Partial<ServerItem> = {}): ServerItem => ({
  _id: id,
  ingredient,
  isChecked: false,
  category: "Other",
  ...more,
});
const at = 1000;

describe("changes waiting to be sent", () => {
  test("show straight away, marked as waiting", () => {
    const items = applyChanges(
      [row("1", "мляко"), row("2", "хляб"), row("3", "сол")],
      [
        { id: "a", kind: "add", clientId: "new", ingredient: "2 домата", at },
        { id: "b", kind: "check", items: ["1", "new"], isChecked: true, at },
        { id: "c", kind: "remove", items: ["2"], at },
      ]
    );
    expect(items.map((i) => [i.ref, i.ingredient, i.isChecked, i.isPending])).toEqual([
      ["1", "мляко", true, true],
      ["3", "сол", false, false],
      ["new", "2 домата", true, true],
    ]);
    expect(items[2].category).toBe("Produce");
  });

  test("an item that reached the server isn't shown twice, and keeps its key", () => {
    const add: Change = { id: "a", kind: "add", clientId: "new", ingredient: "сол", at };
    const before = applyChanges([], [add]);
    const after = applyChanges([row("9", "сол", { clientId: "new" })], [add]);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ ref: "9", key: before[0].key });
    // A tick made while it only had the device's id still finds it
    const ticked = applyChanges(
      [row("9", "сол", { clientId: "new" })],
      [{ id: "b", kind: "check", items: ["new"], isChecked: true, at }]
    );
    expect(ticked[0].isChecked).toBe(true);
  });

  test("a newer tick from another device wins", () => {
    const items = applyChanges(
      [row("1", "мляко", { isChecked: true, checkedAt: 2000 })],
      [{ id: "a", kind: "check", items: ["1"], isChecked: false, at }]
    );
    expect(items[0].isChecked).toBe(true);
  });
});

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}
const check = (id: string): Change => ({ id, kind: "check", items: ["1"], isChecked: true, at });

describe("the store", () => {
  test("survives a reload and keeps what the server hasn't confirmed", () => {
    const storage = fakeStorage();
    const store = createOfflineStore(storage);
    store.save("ana", "s1", [row("1", "мляко")]);
    store.add("ana", [check("a")]);
    store.add("ana", [check("b")]);

    const reloaded = createOfflineStore(storage);
    expect(reloaded.read().saved?.rows).toHaveLength(1);
    // Two tabs on one storage: neither forgets the other's change
    store.add("ana", [check("c")]);
    reloaded.done(["a"]);
    expect(store.read().waiting?.changes.map((c) => c.id)).toEqual(["b", "c"]);
    // useSyncExternalStore needs the same object while nothing changed
    expect(store.read()).toBe(store.read());
  });

  test("one person's changes never go out under another's name", () => {
    const store = createOfflineStore(fakeStorage());
    store.add("ana", [check("a")]);
    store.add("boris", [check("b")]);
    expect(store.read().waiting).toMatchObject({ userId: "boris", changes: [{ id: "b" }] });
  });

  test("a full or broken storage doesn't lose the change or crash", () => {
    const storage = fakeStorage();
    const store = createOfflineStore(storage);
    store.add("ana", [check("a")]);
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    store.add("ana", [check("b")]);
    expect(store.read().waiting?.changes).toHaveLength(2);

    const broken = fakeStorage();
    broken.map.set("kuhnyata.list.v1", "{nope");
    broken.map.set("kuhnyata.list-changes.v1", '{"userId":5}');
    expect(createOfflineStore(broken).read()).toEqual({ saved: null, waiting: null });
  });

  test("clearing leaves nothing behind", () => {
    const storage = fakeStorage();
    const store = createOfflineStore(storage);
    store.save("ana", "s1", [row("1", "мляко")]);
    store.add("ana", [check("a")]);
    store.clear();
    expect(storage.map.size).toBe(0);
  });
});

describe("whose list it is", () => {
  test("the cookie says whether the same person is signed in", () => {
    expect(sessionMark("a=1; __client_uat=1797800000; b=2")).toBe("__client_uat=1797800000");
    expect(sessionMark("__client_uat_Ab1=5; __client_uat=5")).toBe("__client_uat=5;__client_uat_Ab1=5");
    expect(sessionMark("__client_uat=0; __client_uat_Ab1=0")).toBeNull();
    expect(sessionMark("theme=dark")).toBeNull();
  });

  const state = { saved: { userId: "ana", session: "s1", rows: [] }, waiting: null };
  test.each([
    ["offline, same sign-in", { userId: undefined, session: "s1", isOnline: false }, "show"],
    ["offline, Clerk gave up and reports nobody", { userId: null, session: "s1", isOnline: false }, "show"],
    ["still loading", { userId: undefined, session: "s1", isOnline: true }, "show"],
    ["signed in", { userId: "ana", session: "s2", isOnline: true }, "show"],
    ["someone signed in since", { userId: undefined, session: "s2", isOnline: false }, "hide"],
    ["someone else", { userId: "boris", session: "s2", isOnline: true }, "clear"],
    ["signed out on onovaza.com, now offline", { userId: undefined, session: null, isOnline: false }, "clear"],
    ["signed out", { userId: null, session: null, isOnline: true }, "clear"],
  ] as const)("%s", (_, viewer, expected) => {
    expect(savedListFor(state, viewer)).toBe(expected);
  });

  test("nothing saved, nothing to clear", () => {
    expect(savedListFor({ saved: null, waiting: null }, { userId: null, session: null, isOnline: true })).toBe("hide");
  });
});
