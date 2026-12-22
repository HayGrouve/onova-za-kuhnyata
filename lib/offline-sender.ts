// Sends the shopping-list changes stored on this device (lib/offline-list.ts),
// oldest first. Apart from React and Convex, so it can be tested with a fake
// server and clock; components/offline/OfflineSync.tsx runs it.
import type { Change, OfflineState } from "./offline-list";

/** Under `MAX_BATCH` in convex/shoppingList.ts. */
export const SEND_AT_ONCE = 100;
export const RETRY_MS = [2_000, 10_000, 60_000];
/**
 * How often a change may fail before it's dropped, if the change is to blame:
 * the server refused what is in it, or took another one in the meantime. When
 * every change fails it's the server's doing (a broken deploy, say), and they
 * all wait.
 */
export const MAX_TRIES = 4;

type Refused = { index: number; reason: string }[];

type Options = {
  store: {
    read: () => OfflineState;
    done: (ids: string[]) => void;
    subscribe: (listener: () => void) => () => void;
  };
  userId: string;
  /** Rejects when the server fails. With no changes it only shows that the server works. */
  send: (changes: Change[]) => Promise<{ refused: Refused }>;
  /** Runs `work` unless another tab is sending; it would only repeat it. */
  alone: (work: () => Promise<void>) => Promise<void>;
  /** Whether the server failed because of what is in the change. */
  isRefusal: (error: unknown) => boolean;
  /** The server understood the change and said no, e.g. the list is full. */
  onRefused: (change: Change, reason: string) => void;
  /** Given up on. */
  onDropped: (change: Change) => void;
};

const waitAfter = (failures: number) => RETRY_MS[Math.min(Math.max(failures, 1), RETRY_MS.length) - 1];

/** What a change is about; later changes to the same item have to wait for it. */
const itemsOf = (change: Change) => (change.kind === "add" ? [change.clientId] : change.items);

/** Starts sending, now and whenever something is stored. Returns a function that stops it. */
export function startSending({ store, userId, send, alone, isRefusal, onRefused, onDropped }: Options) {
  let isStopped = false;
  let isSending = false;
  /** In a row, of the server as a whole */
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Requests with changes that went through */
  let successes = 0;
  /** Changes that failed by themselves, when to try each again, and `successes` when it first failed */
  const failed = new Map<string, { tries: number; again: number; since: number }>();
  /** Was in a batch that failed, so it goes alone */
  const suspects = new Set<string>();

  const queue = () => {
    const { waiting } = store.read();
    return waiting?.userId === userId ? waiting.changes : [];
  };

  /** The next changes to send together: past the ones that failed and whatever depends on them. */
  const nextBatch = () => {
    const batch: Change[] = [];
    const held = new Set<string>();
    for (const change of queue()) {
      const items = itemsOf(change);
      if ((failed.get(change.id)?.again ?? 0) > Date.now() || items.some((item) => held.has(item))) {
        items.forEach((item) => held.add(item));
        continue;
      }
      if (suspects.has(change.id)) return batch.length ? batch : [change];
      batch.push(change);
      if (batch.length === SEND_AT_ONCE) break;
    }
    return batch;
  };

  const forget = (changes: Change[]) => {
    store.done(changes.map(({ id }) => id));
    for (const { id } of changes) {
      failed.delete(id);
      suspects.delete(id);
    }
  };

  const sendAll = async () => {
    for (let batch = nextBatch(); !isStopped && batch.length > 0; batch = nextBatch()) {
      let refused: Refused;
      try {
        ({ refused } = await send(batch));
      } catch (error) {
        // Is it the change or the server? Throws when nothing gets through,
        // which counts against no change
        await send([]);
        for (const { id } of batch) suspects.add(id);
        if (batch.length > 1) continue;
        const [change] = batch;
        const before = failed.get(change.id);
        const tries = (before?.tries ?? 0) + 1;
        const since = before?.since ?? successes;
        console.warn(`A shopping list change failed (try ${tries}):`, error);
        if (tries >= MAX_TRIES && (isRefusal(error) || successes > since)) {
          forget(batch);
          onDropped(change);
        } else {
          failed.set(change.id, { tries, again: Date.now() + waitAfter(tries), since });
        }
        continue;
      }
      failures = 0;
      successes++;
      forget(batch);
      for (const { index, reason } of refused) if (batch[index]) onRefused(batch[index], reason);
    }
  };

  const start = async () => {
    if (isSending || isStopped || queue().length === 0) return;
    clearTimeout(timer);
    isSending = true;
    let wait = RETRY_MS[0]; // another tab is sending, and may be closed before it's done
    try {
      await alone(async () => {
        await sendAll();
        const times = queue().flatMap(({ id }) => failed.get(id)?.again ?? []);
        if (times.length > 0) wait = Math.max(0, Math.min(...times) - Date.now());
      });
    } catch (error) {
      failures++;
      wait = waitAfter(failures);
      console.warn("Shopping list changes not sent yet:", error);
    }
    isSending = false;
    if (!isStopped && queue().length > 0) timer = setTimeout(() => void start(), wait);
  };

  const unsubscribe = store.subscribe(() => void start());
  void start();
  return () => {
    isStopped = true;
    clearTimeout(timer);
    unsubscribe();
  };
}
