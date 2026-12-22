import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createOfflineStore, type Change } from "./offline-list";
import { MAX_TRIES, RETRY_MS, SEND_AT_ONCE, startSending } from "./offline-sender";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const add = (clientId: string): Change => ({ id: `add-${clientId}`, kind: "add", clientId, ingredient: clientId, at: 1 });
const check = (item: string): Change => ({ id: `check-${item}`, kind: "check", items: [item], isChecked: true, at: 2 });

/** One phone: its storage, the tabs open on it, and a server that can fail. */
function phone() {
  const map = new Map<string, string>();
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
  const server = {
    isDown: false,
    /** Ids of changes it always chokes on */
    bad: new Set<string>(),
    /** Ids of changes it refuses to read */
    invalid: new Set<string>(),
    /** Answers a request without changes, but fails every one with some */
    isBroken: false,
    /** The same, for one kind of change */
    brokenKind: null as Change["kind"] | null,
    refuses: new Set<string>(),
    /** Every request that had changes in it */
    requests: [] as string[][],
    saved: [] as string[],
    delay: 0,
  };
  const send = async (changes: Change[]) => {
    const ids = changes.map(({ id }) => id);
    if (ids.length) server.requests.push(ids);
    if (server.delay) await new Promise((done) => setTimeout(done, server.delay));
    if (ids.some((id) => server.invalid.has(id))) throw new Error("ArgumentValidationError");
    if (changes.some(({ kind }) => kind === server.brokenKind)) throw new Error("Server Error");
    if (server.isDown || (server.isBroken && ids.length > 0) || ids.some((id) => server.bad.has(id))) throw new Error("Server Error");
    server.saved.push(...ids);
    return { refused: ids.flatMap((id, index) => (server.refuses.has(id) ? [{ index, reason: "Пълен" }] : [])) };
  };
  let isLocked = false;
  const alone = async (work: () => Promise<void>) => {
    if (isLocked) return;
    isLocked = true;
    try {
      await work();
    } finally {
      isLocked = false;
    }
  };
  const refused: string[] = [];
  const dropped: string[] = [];
  const openTab = (userId = "ana") => {
    const store = createOfflineStore(storage);
    const stop = startSending({
      store,
      userId,
      send,
      alone,
      isRefusal: (error) => String(error).includes("ArgumentValidationError"),
      onRefused: (changes, reason) => refused.push(`${changes.map(({ id }) => id).join(" ")}: ${reason}`),
      onDropped: (change) => dropped.push(change.id),
    });
    return { store, stop };
  };
  const store = createOfflineStore(storage);
  const waiting = () => store.read().waiting?.changes.map(({ id }) => id) ?? [];
  return { server, openTab, store, waiting, refused, dropped };
}
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

test("sends what was stored before and what comes after, together and in order", async () => {
  const { server, store, openTab, waiting } = phone();
  store.add("ana", [add("a"), check("a")]);
  const tab = openTab();
  await settle();
  tab.store.add("ana", [add("b")]);
  await settle();
  expect(server.requests).toEqual([["add-a", "check-a"], ["add-b"]]);
  expect(waiting()).toEqual([]);

  tab.stop();
  tab.store.add("ana", [add("c")]);
  await settle(60_000);
  expect(waiting()).toEqual(["add-c"]);
});

test("a long queue goes in batches, and a refusal is told once", async () => {
  const { server, store, openTab, refused, waiting } = phone();
  store.add("ana", Array.from({ length: SEND_AT_ONCE + 5 }, (_, i) => add(`${i}`)));
  server.refuses.add("add-101");
  openTab();
  await settle(60_000);
  expect(server.requests.map((ids) => ids.length)).toEqual([SEND_AT_ONCE, 5]);
  expect(refused).toEqual(["add-101: Пълен"]);
  expect(waiting()).toEqual([]);
});

test("while the server is down everything waits, however long it takes", async () => {
  const { server, store, openTab, dropped, waiting } = phone();
  server.isDown = true;
  store.add("ana", [add("a"), add("b")]);
  openTab();
  await settle();
  expect(server.requests).toHaveLength(1);
  await settle(RETRY_MS[0]);
  expect(server.requests).toHaveLength(2);
  await settle(RETRY_MS[1] - 1);
  expect(server.requests).toHaveLength(2);
  await settle(30 * 60_000);
  expect(dropped).toEqual([]);
  expect(waiting()).toEqual(["add-a", "add-b"]);

  server.isDown = false;
  await settle(RETRY_MS[2]);
  // Still together: nothing was wrong with them
  expect(server.requests.at(-1)).toEqual(["add-a", "add-b"]);
  expect(waiting()).toEqual([]);
});

test("a change that always fails is passed by, tried a few times and dropped", async () => {
  const { server, store, openTab, dropped, waiting } = phone();
  server.bad.add("add-bad");
  store.add("ana", [add("a"), add("bad"), check("bad"), add("b")]);
  const tab = openTab();
  await settle();
  // The rest got through; the tick waits for its item
  expect(server.saved).toEqual(["add-a", "add-b"]);
  expect(waiting()).toEqual(["add-bad", "check-bad"]);

  // Adding more doesn't use up its tries
  for (const id of ["c", "d", "e", "f", "g"]) {
    tab.store.add("ana", [add(id)]);
    await settle(10);
  }
  expect(server.saved).toHaveLength(7);
  expect(dropped).toEqual([]);

  await settle(RETRY_MS[0] + RETRY_MS[1] + 2 * RETRY_MS[2]);
  expect(dropped).toEqual(["add-bad"]);
  // Its first failure came before another add was saved, and doesn't count
  expect(server.requests.filter((ids) => ids.length === 1 && ids[0] === "add-bad")).toHaveLength(1 + MAX_TRIES);
  expect(waiting()).toEqual([]);
});

test("when a broken deploy fails every change, all of them wait for the next one", async () => {
  const { server, store, openTab, dropped, waiting } = phone();
  store.add("ana", [add("before")]);
  const tab = openTab();
  await settle();
  server.isBroken = true;
  tab.store.add("ana", [add("a"), check("a"), add("b")]);
  await settle(60 * 60_000);
  expect(dropped).toEqual([]);
  expect(waiting()).toEqual(["add-a", "check-a", "add-b"]);
  server.isBroken = false;
  await settle(2 * RETRY_MS[2]);
  expect(server.saved).toEqual(["add-before", "add-a", "check-a", "add-b"]);
  expect(dropped).toEqual([]);
});

test("a lone change that fails waits until another one shows the server works", async () => {
  const { server, store, openTab, dropped, waiting } = phone();
  server.bad.add("add-bad");
  store.add("ana", [add("bad")]);
  const tab = openTab();
  await settle(60 * 60_000);
  expect(waiting()).toEqual(["add-bad"]);
  tab.store.add("ana", [add("a")]);
  await settle((MAX_TRIES - 1) * RETRY_MS[2]);
  expect(server.saved).toEqual(["add-a"]);
  expect(waiting()).toEqual(["add-bad"]);
  await settle(RETRY_MS[2]);
  expect(dropped).toEqual(["add-bad"]);
});

test("a tick that gets through doesn't cost the adds that a broken deploy fails", async () => {
  const { server, store, openTab, dropped, waiting } = phone();
  server.brokenKind = "add";
  store.add("ana", [add("a"), add("b"), add("c")]);
  const tab = openTab();
  await settle(10);
  for (const id of ["x", "y"]) {
    tab.store.add("ana", [check(id)]);
    await settle(5 * 60_000);
  }
  expect(server.saved).toEqual(["check-x", "check-y"]);
  expect(dropped).toEqual([]);
  expect(waiting()).toEqual(["add-a", "add-b", "add-c"]);

  server.brokenKind = null;
  await settle(RETRY_MS[2]);
  expect(server.saved.slice(2)).toEqual(["add-a", "add-b", "add-c"]);
});

test("everything a full list refuses is told together, over several batches", async () => {
  const { server, store, openTab, refused } = phone();
  const ids = Array.from({ length: SEND_AT_ONCE + 5 }, (_, i) => `${i}`);
  store.add("ana", ids.map(add));
  ids.slice(-20).forEach((id) => server.refuses.add(`add-${id}`));
  openTab();
  await settle(60_000);
  expect(refused).toHaveLength(1);
  expect(refused[0].match(/add-/g)).toHaveLength(20);
});

test("an add the server refused is no proof that it can save one", async () => {
  const { server, store, openTab, dropped, refused } = phone();
  server.bad.add("add-bad");
  server.refuses.add("add-full");
  store.add("ana", [add("bad"), add("full")]);
  openTab();
  await settle(60 * 60_000);
  expect(refused).toHaveLength(1);
  expect(dropped).toEqual([]);
});

test("after a long outage one more failure doesn't drop a change", async () => {
  const { server, store, openTab, dropped, waiting } = phone();
  server.isBroken = true;
  store.add("ana", [add("a"), add("b")]);
  openTab();
  await settle(30 * 60_000);
  // Back, but the second one fails three more times
  server.isBroken = false;
  server.bad.add("add-b");
  await settle(3 * RETRY_MS[2]);
  expect(server.saved).toEqual(["add-a"]);
  expect(dropped).toEqual([]);
  expect(waiting()).toEqual(["add-b"]);
  server.bad.clear();
  await settle(RETRY_MS[2]);
  expect(server.saved).toEqual(["add-a", "add-b"]);
  expect(dropped).toEqual([]);
});

test("a change refused for what is in it is dropped even when it's the only one", async () => {
  const { server, store, openTab, dropped } = phone();
  server.invalid.add("add-bad");
  store.add("ana", [add("bad")]);
  openTab();
  await settle(RETRY_MS[0] + RETRY_MS[1] + RETRY_MS[2]);
  expect(dropped).toEqual(["add-bad"]);
});

test("a change that fails once is saved on the next try", async () => {
  const { server, store, openTab, dropped } = phone();
  server.bad.add("add-a");
  store.add("ana", [add("a"), check("a")]);
  openTab();
  await settle();
  server.bad.clear();
  await settle(RETRY_MS[0]);
  expect(server.saved).toEqual(["add-a", "check-a"]);
  await settle(60 * 60_000);
  expect(dropped).toEqual([]);
});

test("two tabs send every change once, and the second takes over from a closed one", async () => {
  const { server, store, openTab, waiting } = phone();
  server.delay = 500;
  store.add("ana", [add("a"), add("b")]);
  const first = openTab();
  const second = openTab();
  await settle(600);
  expect(server.requests).toEqual([["add-a", "add-b"]]);

  // Closed while the server is down, with a change waiting
  server.isDown = true;
  first.store.add("ana", [add("c")]);
  await settle(600);
  first.stop();
  server.isDown = false;
  second.store.refresh();
  await settle(RETRY_MS[0] + 1000);
  expect(server.saved).toEqual(["add-a", "add-b", "add-c"]);
  expect(waiting()).toEqual([]);
});

test("nothing goes out under another person's name", async () => {
  const { server, store, openTab, waiting } = phone();
  store.add("ana", [add("a")]);
  openTab("boris");
  await settle(60_000);
  expect(server.requests).toEqual([]);
  expect(waiting()).toEqual(["add-a"]);
});
