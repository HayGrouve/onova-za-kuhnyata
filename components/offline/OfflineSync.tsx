"use client";

// Keeps the shopping list usable without a connection, from any page: saves
// the latest list on the device, sends the changes made offline, and wipes
// both when the person signs out or someone else signs in.
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth, useClerk } from "@clerk/nextjs";
import { useConvexAuth, useConvexConnectionState, useMutation, useQuery } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { sessionMark, type Change } from "@/lib/offline-list";
import { offlineStore, useOfflineState, useSavedListUse } from "@/hooks/use-shopping-list";

/** Under `MAX_BATCH` in convex/shoppingList.ts. */
const SEND_AT_ONCE = 100;
const RETRY_MS = [2_000, 10_000, 60_000];

type Sent = FunctionArgs<typeof api.shoppingList.sync>["changes"][number];

/** A change as the server takes it: without our own id and the recipe's title. */
function toSend(change: Change): Sent {
  if (change.kind !== "add") {
    const { items, at } = change;
    return change.kind === "check"
      ? { kind: "check", items, isChecked: change.isChecked, at }
      : { kind: "remove", items, at };
  }
  const { kind, clientId, ingredient, at, isChecked, recipeId, category, planDate } = change;
  return { kind, clientId, ingredient, at, isChecked, recipeId: recipeId as Id<"recipes">, category, planDate };
}

/** One tab sends at a time; the others would only repeat it. */
async function alone(work: () => Promise<void>) {
  if (!navigator.locks) return await work();
  await navigator.locks.request("kuhnyata.list-sync", { ifAvailable: true }, async (lock) => {
    if (lock) await work();
  });
}

const RELOADED_KEY = "kuhnyata.reloaded";
const RELOAD_EVERY_MS = 5 * 60_000;

function isTyping() {
  const field = document.activeElement;
  return field instanceof HTMLInputElement && field.type !== "checkbox" && field.value !== "";
}

export function OfflineSync() {
  const { userId } = useAuth();
  const { isAuthenticated } = useConvexAuth();
  const { isWebSocketConnected } = useConvexConnectionState();
  const sync = useMutation(api.shoppingList.sync);
  const rows = useQuery(api.shoppingList.listWithDetails, isAuthenticated ? {} : "skip");
  const state = useOfflineState();
  const use = useSavedListUse(state);

  useEffect(() => {
    if (use === "clear") offlineStore.clear();
  }, [use]);

  useEffect(() => {
    if (!rows || !userId || !isAuthenticated) return;
    offlineStore.save(
      userId,
      sessionMark(document.cookie),
      rows.map(({ _id, ingredient, isChecked, category, recipeId, recipeTitle, planDate, clientId, checkedAt }) => ({
        _id, ingredient, isChecked, category, recipeId, recipeTitle, planDate, clientId, checkedAt,
      }))
    );
  }, [rows, userId, isAuthenticated]);

  // --- Sending ---
  const canSend = isAuthenticated && isWebSocketConnected && !!userId;
  useEffect(() => {
    if (!canSend) return;
    let isStopped = false;
    let isSending = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const queue = () => {
      const { waiting } = offlineStore.read();
      return waiting?.userId === userId ? waiting.changes : [];
    };

    const sendAll = async () => {
      while (!isStopped && queue().length > 0) {
        // After repeated failures one by one, so a single bad change can't hold up the rest
        const batch = queue().slice(0, failures > 1 ? 1 : SEND_AT_ONCE);
        const { refused } = await sync({ changes: batch.map(toSend) });
        offlineStore.done(batch.map(({ id }) => id));
        failures = 0;
        for (const { index, reason } of refused) {
          const change = batch[index];
          toast.error(
            change?.kind === "add" ? `Не успях да добавя „${change.ingredient}“` : "Не успях да запазя промяната",
            { description: reason }
          );
        }
      }
    };
    const start = async () => {
      if (isSending || isStopped || queue().length === 0) return;
      clearTimeout(timer);
      isSending = true;
      try {
        await alone(sendAll);
      } catch (error) {
        failures++;
        console.warn("Shopping list changes not sent yet:", error);
      }
      isSending = false;
      // It failed, or another tab is sending and may be closed before it's done
      if (!isStopped && queue().length > 0) {
        timer = setTimeout(() => void start(), RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
      }
    };

    const unsubscribe = offlineStore.subscribe(() => void start());
    void start();
    return () => {
      isStopped = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [canSend, userId, sync]);

  // --- Coming back online ---
  // Clerk gives up when a page opens without a connection and doesn't try again
  // by itself, so nobody is signed in and nothing can be sent. Everything is
  // stored, so load the list page afresh once the network answers.
  const { status } = useClerk();
  const pathname = usePathname();
  const isStranded = status === "error" && isWebSocketConnected && pathname === "/shopping-list";
  useEffect(() => {
    if (!isStranded) return;
    // Not again and again while it's Clerk that is down
    const last = Number(sessionStorage.getItem(RELOADED_KEY) ?? 0);
    const timer = setInterval(() => {
      if (Date.now() - last < RELOAD_EVERY_MS || isTyping()) return;
      sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
      window.location.reload();
    }, 1000);
    return () => clearInterval(timer);
  }, [isStranded]);

  // --- The page itself ---
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // A new address per deployment replaces the old worker straight away
    navigator.serviceWorker
      .register(`/sw.js?v=${encodeURIComponent(process.env.NEXT_PUBLIC_BUILD_ID ?? "0")}`, { updateViaCache: "none" })
      .catch((error) => console.warn("No offline list on this device:", error));
  }, []);

  useEffect(() => {
    if (!isAuthenticated || process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // Signed in, so /shopping-list answers with the page and not with sign-in
    void navigator.serviceWorker.ready.then(({ active }) => active?.postMessage({ type: "save-list-page" }));
  }, [isAuthenticated]);

  return null;
}
