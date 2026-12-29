"use client";

// Keeps the shopping list usable without a connection, from any page: saves
// the latest list on the device and sends the changes made offline. Wipes both,
// and the recipe drafts, when the person signs out or someone else signs in.
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth, useClerk } from "@clerk/nextjs";
import { useConvexAuth, useConvexConnectionState, useMutation, useQuery } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { hasLeft, sessionMark, type Change } from "@/lib/offline-list";
import { startSending } from "@/lib/offline-sender";
import { pluralize } from "@/lib/utils";
import { recipeDrafts } from "@/hooks/use-recipe-draft";
import { offlineStore, useOfflineState, useSavedListUse, useViewer } from "@/hooks/use-shopping-list";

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

/** What a change was meant to do, to say that it didn't. */
function wanted(change: Change) {
  if (change.kind === "add") return { what: `добавя „${change.ingredient}“`, retry: "Добави го пак." };
  const [first, ...more] = (offlineStore.read().saved?.rows ?? [])
    .filter(({ _id, clientId }) => change.items.includes(_id) || (!!clientId && change.items.includes(clientId)))
    .map(({ ingredient }) => ingredient);
  const name = first ? `„${first}“${more.length ? ` и още ${more.length}` : ""}` : "продукт от списъка";
  if (change.kind === "remove") return { what: `махна ${name}`, retry: "Махни го пак." };
  return change.isChecked
    ? { what: `отметна ${name}`, retry: "Отметни го пак." }
    : { what: `махна отметката на ${name}`, retry: "Махни я пак." };
}

/** The same for several, e.g. a whole recipe that a full list has no room for. */
function wantedAll(changes: Change[]) {
  if (changes.length === 1) return wanted(changes[0]).what;
  return changes.every(({ kind }) => kind === "add")
    ? `добавя ${pluralize(changes.length, "продукт", "продукта")}`
    : `запазя ${changes.length} промени в списъка`;
}

/**
 * Without a connection Clerk's script can't load, and Clerk leaves that promise
 * rejected with nobody to catch it. It's expected here: the saved list is
 * shown, and `isStranded` below brings Clerk back.
 */
function ignoreMissingClerk(event: PromiseRejectionEvent) {
  const code: unknown = event.reason?.code;
  if (typeof code === "string" && code.startsWith("failed_to_load_clerk")) event.preventDefault();
}
// Not in an effect: Clerk can give up before the first one runs
if (typeof window !== "undefined") window.addEventListener("unhandledrejection", ignoreMissingClerk);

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

  const viewer = useViewer();
  useEffect(() => {
    if (viewer) recipeDrafts.sweep((owner) => hasLeft(owner, viewer));
  });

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
    return startSending({
      store: offlineStore,
      userId,
      send: (changes) => sync({ changes: changes.map(toSend) }),
      alone,
      // Convex's own check of the arguments has no type; production may hide its
      // name, and then the change waits until another one goes through
      isRefusal: (error) => error instanceof ConvexError || String(error).includes("ArgumentValidationError"),
      onRefused: (changes, reason) => toast.error(`Не успях да ${wantedAll(changes)}`, { description: reason }),
      onDropped: (change) => {
        const { what, retry } = wanted(change);
        toast.error(`Не успях да ${what}`, { description: `Опитах няколко пъти. ${retry}`, duration: 15_000 });
      },
    });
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
