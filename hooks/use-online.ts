"use client";

// Writing to the server from a phone that may have no connection. Convex keeps
// a write made without one and says nothing until it's back, so a button would
// spin forever or do nothing at all. Every write goes through here instead,
// except the shopping list's, which are stored on the device and sent later
// (hooks/use-shopping-list.ts).
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useAction, useConvex, useConvexConnectionState, useMutation, type ConvexReactClient } from "convex/react";
import type { FunctionReference, FunctionReturnType, OptionalRestArgs } from "convex/server";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { errorText } from "@/lib/error-text";

export function subscribeToNetwork(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/** How long a connection may be down before it counts: phones drop it briefly when you switch apps. */
export const CONNECTING_MS = 4000;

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

/** A ConvexError, so it's shown in its own words wherever the server's refusals are. */
class NoConnectionError extends ConvexError<string> {
  constructor(
    message: string,
    /** The call went out before the connection dropped, so only its answer may be missing */
    readonly wasSent: boolean
  ) {
    super(message);
  }
}

/** To the console, unless it was only the connection: that is no fault, and it is said on screen. */
export function logFailure(what: string, error: unknown) {
  if (!(error instanceof NoConnectionError)) console.error(what, error);
}

const OFFLINE = "Няма връзка. Опитай пак, когато имаш интернет.";
const LOST = "Връзката прекъсна. Щом се върне, ще довърша.";

/**
 * Whether a call that failed like this may have worked all the same: the answer
 * got lost on the way. A refusal from the server is an answer.
 */
export const mayHaveWorked = (error: unknown) =>
  error instanceof NoConnectionError ? error.wasSent : !(error instanceof ConvexError);

/** For what can't even start without a connection, e.g. a dialog that ends in a write. */
export function sayOffline() {
  toast.error("Няма връзка", { id: "offline", description: "Опитай пак, когато имаш интернет." });
}

/** Calls `onDown` once the connection has been down for a while. Returns a function that stops watching. */
function watchConnection(convex: ConvexReactClient, onDown: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    const isUp = navigator.onLine && convex.connectionState().isWebSocketConnected;
    if (isUp) {
      clearTimeout(timer);
      timer = undefined;
    } else {
      timer ??= setTimeout(onDown, CONNECTING_MS);
    }
  };
  const stops = [convex.subscribeToConnectionState(check), subscribeToNetwork(check)];
  check();
  return () => {
    clearTimeout(timer);
    stops.forEach((stop) => stop());
  };
}

/** Resolves as soon as there's a connection; rejects at once without a network, or after a while. */
async function connected(convex: ConvexReactClient) {
  if (!navigator.onLine) throw new NoConnectionError(OFFLINE, false);
  if (convex.connectionState().isWebSocketConnected) return;
  await new Promise<void>((resolve, reject) => {
    const stop = convex.subscribeToConnectionState(({ isWebSocketConnected }) => {
      if (isWebSocketConnected) finish(resolve);
    });
    const timer = setTimeout(() => finish(() => reject(new NoConnectionError(OFFLINE, false))), CONNECTING_MS);
    const finish = (then: () => void) => {
      clearTimeout(timer);
      stop();
      then();
    };
  });
}

/**
 * What to do when the connection drops before the answer:
 *
 * - "report" stops waiting and says so. Convex still finishes a write it has
 *   taken, so its result is told when it comes.
 * - "repeat" stops waiting, for what is safe to simply do again.
 * - "wait" keeps waiting. The page has to say why, with `OfflineNotice`.
 */
type WhenLost = "report" | "repeat" | "wait";

/** Runs a call to the server that never hangs without a word; see `WhenLost`. */
export function useOnline() {
  const convex = useConvex();
  return useCallback(
    async <T>(call: () => Promise<T>, whenLost: WhenLost = "report"): Promise<T> => {
      await connected(convex);
      const answer = call();
      if (whenLost === "wait") return await answer;
      return await new Promise<T>((resolve, reject) => {
        const stop = watchConnection(convex, () => {
          stop();
          if (whenLost === "repeat") return reject(new NoConnectionError(OFFLINE, true));
          reject(new NoConnectionError(LOST, true));
          answer.then(
            () => toast.success("Връзката се върна и промяната е запазена"),
            (error) => toast.error("Промяната не мина", { description: errorText(error) })
          );
        });
        answer.then(resolve, reject).finally(stop);
      });
    },
    [convex]
  );
}

/** `useMutation` that fails with "Няма връзка" instead of waiting for one. */
export function useOnlineMutation<M extends FunctionReference<"mutation">>(mutation: M, whenLost?: WhenLost) {
  const run = useOnline();
  const mutate = useMutation(mutation);
  return useCallback(
    (...args: OptionalRestArgs<M>): Promise<FunctionReturnType<M>> => run(() => mutate(...args), whenLost),
    [run, mutate, whenLost]
  );
}

/** `useAction` the same way. An action isn't resumed when the connection comes back, so it can be repeated. */
export function useOnlineAction<A extends FunctionReference<"action">>(action: A) {
  const run = useOnline();
  const act = useAction(action);
  return useCallback(
    (...args: OptionalRestArgs<A>): Promise<FunctionReturnType<A>> => run(() => act(...args), "repeat"),
    [run, act]
  );
}
