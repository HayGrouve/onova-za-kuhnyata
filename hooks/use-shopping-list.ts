"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useAuth } from "@clerk/nextjs";
import { useConvexAuth, useConvexConnectionState, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  applyChanges,
  createOfflineStore,
  savedListFor,
  sessionMark,
  type Change,
  type ListItem,
  type NewItem,
  type OfflineState,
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

function subscribeToNetwork(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

const CONNECTING_MS = 4000;

/**
 * Whether changes reach the server now. The browser's own flag misses a shop's
 * dead Wi-Fi, so a connection that stays down for a few seconds counts too.
 */
export function useIsOffline() {
  const isOnline = useSyncExternalStore(subscribeToNetwork, () => navigator.onLine, () => true);
  const { isWebSocketConnected } = useConvexConnectionState();
  const [isStuck, setIsStuck] = useState(false);
  useEffect(() => {
    if (isWebSocketConnected) return;
    const timer = setTimeout(() => setIsStuck(true), CONNECTING_MS);
    return () => {
      clearTimeout(timer);
      setIsStuck(false);
    };
  }, [isWebSocketConnected]);
  return !isOnline || (!isWebSocketConnected && isStuck);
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

/** What to do with the list saved on this device; see `savedListFor`. */
export function useSavedListUse(state: OfflineState) {
  const { isLoaded, userId } = useAuth();
  const isOnline = useSyncExternalStore(subscribeToNetwork, () => navigator.onLine, () => true);
  // Nothing is shown before hydration, when there is no cookie to look at
  const isClient = useSyncExternalStore(() => () => {}, () => true, () => false);
  if (!isClient) return "hide";
  return savedListFor(state, {
    userId: isLoaded ? (userId ?? null) : undefined,
    session: sessionMark(document.cookie),
    isOnline,
  });
}

/**
 * The shopping list with this device's unsent changes on top. Every change is
 * stored first and sent by `OfflineSync`, so ticking works the same with and
 * without a connection.
 *
 * `items` is undefined while loading, and null when there's no connection and
 * nothing saved to show.
 */
export function useShoppingList() {
  const { isAuthenticated } = useConvexAuth();
  const { userId } = useAuth();
  const rows = useQuery(api.shoppingList.listWithDetails, isAuthenticated ? {} : "skip");
  const state = useOfflineState();
  const use = useSavedListUse(state);
  const isOffline = useIsOffline();

  const owner = userId ?? (use === "show" ? (state.saved?.userId ?? null) : null);
  const savedRows = use === "show" ? state.saved?.rows : undefined;
  const shown = rows ?? savedRows;
  const changes = state.waiting && state.waiting.userId === owner ? state.waiting.changes : undefined;
  const isLate = useIsLate(changes?.[0]?.id);
  const items = useMemo<ListItem[] | undefined>(
    () => shown && applyChanges(shown, changes ?? []),
    [shown, changes]
  );

  const change = useCallback(
    (...made: ChangeInput[]) => {
      if (!owner) return;
      const at = Date.now();
      offlineStore.add(owner, made.map((one) => ({ ...one, id: crypto.randomUUID(), at }) as Change));
    },
    [owner]
  );
  const add = useCallback(
    (added: NewItem[]) =>
      change(...added.map((item) => ({ kind: "add" as const, clientId: crypto.randomUUID(), ...item }))),
    [change]
  );
  const setChecked = useCallback(
    (refs: string[], isChecked: boolean) => change({ kind: "check", items: refs, isChecked }),
    [change]
  );
  const remove = useCallback((refs: string[]) => change({ kind: "remove", items: refs }), [change]);

  return {
    items: items ?? (isOffline ? null : undefined),
    isOffline,
    /** Changes the person should know are still on this device only */
    waitingCount: isOffline || isLate ? (changes?.length ?? 0) : 0,
    add,
    setChecked,
    remove,
  };
}

type WithoutStamp<T> = T extends unknown ? Omit<T, "id" | "at"> : never;
type ChangeInput = WithoutStamp<Change>;
