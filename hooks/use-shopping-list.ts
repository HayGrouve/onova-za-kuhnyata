"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useAuth } from "@clerk/nextjs";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { CONNECTING_MS, subscribeToNetwork, useIsOffline } from "@/hooks/use-online";
import {
  applyChanges,
  createOfflineStore,
  savedListFor,
  sessionMark,
  type Change,
  type ListItem,
  type NewItem,
  type OfflineState,
  type Viewer,
} from "@/lib/offline-list";

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked by the browser's settings
  }
}

/** One store per page; the server render sees an empty one. */
export const offlineStore = createOfflineStore(typeof window === "undefined" ? null : browserStorage());

const NOTHING: OfflineState = { saved: null, waiting: null };

function subscribe(listener: () => void) {
  const onStorage = () => offlineStore.refresh();
  const unsubscribe = offlineStore.subscribe(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    unsubscribe();
    window.removeEventListener("storage", onStorage);
  };
}

export function useOfflineState() {
  return useSyncExternalStore(subscribe, offlineStore.read, () => NOTHING);
}

/** Whether changes have been waiting long enough to say so. */
function useIsLate(oldestId: string | undefined) {
  const [lateId, setLateId] = useState<string>();
  useEffect(() => {
    if (!oldestId) return;
    const timer = setTimeout(() => setLateId(oldestId), CONNECTING_MS);
    return () => clearTimeout(timer);
  }, [oldestId]);
  return !!oldestId && lateId === oldestId;
}

/** Who is here, as far as this device can tell; null before hydration, when there is no cookie to look at. */
export function useViewer(): Viewer | null {
  const { isLoaded, userId } = useAuth();
  const isOnline = useSyncExternalStore(subscribeToNetwork, () => navigator.onLine, () => true);
  const isClient = useSyncExternalStore(() => () => {}, () => true, () => false);
  if (!isClient) return null;
  return { userId: isLoaded ? (userId ?? null) : undefined, session: sessionMark(document.cookie), isOnline };
}

/** What to do with the list saved on this device; see `savedListFor`. */
export function useSavedListUse(state: OfflineState) {
  const viewer = useViewer();
  return viewer ? savedListFor(state, viewer) : "hide";
}

/** Whose list this device changes now: the person signed in, or the saved list's owner. */
function useListOwner() {
  const { userId } = useAuth();
  const state = useOfflineState();
  const use = useSavedListUse(state);
  return { state, use, owner: userId ?? (use === "show" ? (state.saved?.userId ?? null) : null) };
}

/**
 * Changes to the shopping list, from any page. Every one is stored first and
 * sent by `OfflineSync`, so they work the same with and without a connection.
 */
export function useListChanges() {
  const { owner } = useListOwner();
  const change = useCallback(
    (...made: ChangeInput[]) => {
      if (!owner) return;
      const at = Date.now();
      offlineStore.add(owner, made.map((one) => ({ ...one, id: crypto.randomUUID(), at }) as Change));
    },
    [owner]
  );
  /** Returns what `remove` needs to take them back. */
  const add = useCallback(
    (added: NewItem[]) => {
      const made = added.map((item) => ({ kind: "add" as const, clientId: crypto.randomUUID(), ...item }));
      change(...made);
      return made.map(({ clientId }) => clientId);
    },
    [change]
  );
  const setChecked = useCallback(
    (refs: string[], isChecked: boolean) => change({ kind: "check", items: refs, isChecked }),
    [change]
  );
  const remove = useCallback((refs: string[]) => change({ kind: "remove", items: refs }), [change]);
  return { add, setChecked, remove };
}

/**
 * The shopping list with this device's unsent changes on top.
 *
 * `items` is undefined while loading, and null when there's no connection and
 * nothing saved to show.
 */
export function useShoppingList() {
  const { isAuthenticated } = useConvexAuth();
  const rows = useQuery(api.shoppingList.listWithDetails, isAuthenticated ? {} : "skip");
  const { state, use, owner } = useListOwner();
  const isOffline = useIsOffline();

  const savedRows = use === "show" ? state.saved?.rows : undefined;
  const shown = rows ?? savedRows;
  const changes = state.waiting && state.waiting.userId === owner ? state.waiting.changes : undefined;
  const isLate = useIsLate(changes?.[0]?.id);
  const items = useMemo<ListItem[] | undefined>(
    () => shown && applyChanges(shown, changes ?? []),
    [shown, changes]
  );

  return {
    items: items ?? (isOffline ? null : undefined),
    isOffline,
    /** Changes the person should know are still on this device only */
    waitingCount: isOffline || isLate ? (changes?.length ?? 0) : 0,
    ...useListChanges(),
  };
}

type WithoutStamp<T> = T extends unknown ? Omit<T, "id" | "at"> : never;
type ChangeInput = WithoutStamp<Change>;
