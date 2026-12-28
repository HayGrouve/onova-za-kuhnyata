// The shopping list on a phone without a connection: the last list the server
// sent, plus the changes made here that it hasn't confirmed yet. Both live in
// localStorage, so they survive a reload and closing the app. The logic is
// here; hooks/use-shopping-list.ts shows it and components/offline/OfflineSync.tsx
// sends the changes and clears everything on sign-out.
import { aisleOf } from "@/convex/categories";

/** A row as `shoppingList.listWithDetails` returns it (the parts the list uses). */
export type ServerItem = {
  _id: string;
  ingredient: string;
  isChecked: boolean;
  category: string;
  recipeId?: string;
  recipeTitle?: string;
  planDate?: string;
  clientId?: string;
  checkedAt?: number;
};

export type ListItem = Omit<ServerItem, "_id"> & {
  /** The row id, or the clientId of an item the server hasn't seen */
  ref: string;
  /** Stays the same when an item added here gets its row, so the list doesn't jump */
  key: string;
  /** Has a change the server hasn't confirmed */
  isPending: boolean;
};

export type NewItem = {
  ingredient: string;
  isChecked?: boolean;
  category?: string;
  recipeId?: string;
  recipeTitle?: string;
  planDate?: string;
};

/** What `shoppingList.sync` takes, with an id to strike it off by. */
export type Change = { id: string } & (
  | ({ kind: "add"; clientId: string; at: number } & NewItem)
  | { kind: "check"; items: string[]; isChecked: boolean; at: number }
  | { kind: "remove"; items: string[]; at: number }
);

/** The server's rows with the waiting changes applied, the way `sync` will apply them. */
export function applyChanges(rows: ServerItem[], changes: Change[]): ListItem[] {
  let items: ListItem[] = rows.map(({ _id, ...row }) => ({
    ...row,
    ref: _id,
    key: row.clientId ?? _id,
    isPending: false,
  }));
  for (const change of changes) {
    if (change.kind === "add") {
      if (items.some((item) => item.clientId === change.clientId)) continue;
      items.push({
        ref: change.clientId,
        key: change.clientId,
        clientId: change.clientId,
        ingredient: change.ingredient,
        isChecked: change.isChecked ?? false,
        category: aisleOf(change.ingredient, change.category),
        recipeId: change.recipeId,
        recipeTitle: change.recipeTitle,
        planDate: change.planDate,
        checkedAt: change.at,
        isPending: true,
      });
      continue;
    }
    const targets = new Set(change.items);
    const hit = (item: ListItem) => targets.has(item.ref) || (!!item.clientId && targets.has(item.clientId));
    if (change.kind === "remove") items = items.filter((item) => !hit(item));
    else {
      items = items.map((item) =>
        hit(item) && (item.checkedAt ?? 0) <= change.at
          ? { ...item, isChecked: change.isChecked, checkedAt: change.at, isPending: true }
          : item
      );
    }
  }
  return items;
}

// --- Whose list it is ------------------------------------------------------------

/**
 * Clerk keeps `__client_uat`, the time of the last sign-in or sign-out, in a
 * cookie scripts can read, on every онова за address. It tells whether the
 * same person is still signed in while Clerk itself can't load.
 */
export function sessionMark(cookie: string): string | null {
  const marks = cookie
    .split(";")
    .map((part) => part.trim())
    .filter((part) => /^__client_uat(?:_[^=]*)?=/.test(part) && !/=0?$/.test(part));
  return marks.length ? marks.sort().join(";") : null;
}

// --- Storage -----------------------------------------------------------------------

type Saved = {
  userId: string;
  /** `sessionMark` when it was saved */
  session: string | null;
  rows: ServerItem[];
};
type Waiting = { userId: string; changes: Change[] };
export type OfflineState = { saved: Saved | null; waiting: Waiting | null };

const SAVED_KEY = "kuhnyata.list.v1";
const WAITING_KEY = "kuhnyata.list-changes.v1";
const EMPTY: OfflineState = { saved: null, waiting: null };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Used when the browser refuses localStorage: works until the page closes. */
function memoryStore(): Store {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function parse<T>(raw: string | null, valid: (value: Partial<T>) => boolean): T | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as T;
    return value && valid(value) ? value : null;
  } catch {
    return null;
  }
}

/** The saved list and waiting changes, shared by all tabs. */
export function createOfflineStore(preferred: Store | null) {
  let store = preferred ?? memoryStore();
  const listeners = new Set<() => void>();
  let raw: [string | null, string | null] = [null, null];
  let state = EMPTY;

  const read = (): OfflineState => {
    const now: typeof raw = [store.getItem(SAVED_KEY), store.getItem(WAITING_KEY)];
    if (now[0] !== raw[0] || now[1] !== raw[1]) {
      raw = now;
      state = {
        saved: parse<Saved>(now[0], (v) => typeof v.userId === "string" && Array.isArray(v.rows)),
        waiting: parse<Waiting>(now[1], (v) => typeof v.userId === "string" && Array.isArray(v.changes)),
      };
    }
    return state;
  };
  const write = (key: string, value: unknown) => {
    const text = JSON.stringify(value);
    try {
      store.setItem(key, text);
    } catch {
      // Full or blocked: carry on in memory rather than lose the change
      const memory = memoryStore();
      for (const k of [SAVED_KEY, WAITING_KEY]) {
        const old = store.getItem(k);
        if (old !== null) memory.setItem(k, old);
      }
      memory.setItem(key, text);
      store = memory;
    }
    listeners.forEach((listener) => listener());
  };

  return {
    read,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Another tab wrote; its `storage` event ends up here. */
    refresh: () => listeners.forEach((listener) => listener()),

    save(userId: string, session: string | null, rows: ServerItem[]) {
      const value: Saved = { userId, session, rows };
      if (JSON.stringify(value) !== store.getItem(SAVED_KEY)) write(SAVED_KEY, value);
    },
    add(userId: string, changes: Change[]) {
      const { waiting } = read();
      const before = waiting?.userId === userId ? waiting.changes : [];
      write(WAITING_KEY, { userId, changes: [...before, ...changes] });
    },
    /** Strikes off changes the server has handled. */
    done(ids: string[]) {
      const { waiting } = read();
      if (!waiting) return;
      const handled = new Set(ids);
      write(WAITING_KEY, { ...waiting, changes: waiting.changes.filter(({ id }) => !handled.has(id)) });
    },
    clear() {
      if (store.getItem(SAVED_KEY) === null && store.getItem(WAITING_KEY) === null) return;
      store.removeItem(SAVED_KEY);
      store.removeItem(WAITING_KEY);
      listeners.forEach((listener) => listener());
    },
  };
}

/** Who is using the app right now, as far as this device can tell. */
export type Viewer = {
  /** Clerk's answer; undefined until it has loaded, which it can't offline */
  userId: string | null | undefined;
  session: string | null;
  isOnline: boolean;
};

/**
 * Whether the person who kept something on this device is gone: they signed
 * out, here or on onovaza.com, or someone else is here now. Offline, Clerk can
 * wrongly report nobody, so then only the cookie counts.
 */
export function hasLeft(owner: string, viewer: Viewer): boolean {
  if (viewer.userId) return viewer.userId !== owner;
  return viewer.session === null || (viewer.userId === null && viewer.isOnline);
}

/**
 * What to do with the list saved on this device: "show" it, "hide" it while it
 * isn't clear whose turn it is, or "clear" it because its owner has left.
 */
export function savedListFor({ saved, waiting }: OfflineState, viewer: Viewer): "show" | "hide" | "clear" {
  const owner = saved?.userId ?? waiting?.userId;
  if (!owner) return "hide";
  if (waiting && saved && waiting.userId !== saved.userId) return "clear";
  if (hasLeft(owner, viewer)) return "clear";
  if (viewer.userId) return "show";
  return saved && viewer.session === saved.session ? "show" : "hide";
}
