// Gets Convex its token from Clerk, through a lost connection. Apart from React
// and Clerk, so it can be tested with a fake session, network and clock;
// hooks/use-session-token.ts runs it.
//
// Clerk answers null without a connection. Convex takes null for "signed out",
// forgets who this is and never asks again, so an outage longer than the
// token's minute would sign people out until they reload. Here null is an
// answer only when the session is really over.

/** Between tries; `onWake` cuts it short. */
export const TRY_AGAIN_MS = [1_000, 2_000, 5_000, 10_000, 30_000];
/**
 * How long Convex waits for the first token of a session while there is a
 * network. It connects only after that answer, so public recipes would never
 * load while Clerk is down. Later on it isn't hurried: who this is, is known.
 */
export const FIRST_TOKEN_MS = 10_000;
/** Clerk repeats a failed request itself, for minutes, so few at a time are enough. */
const MAX_PENDING = 3;

export type SessionTokenOptions = {
  sessionId: string;
  session: {
    /** The id of Clerk's session now; undefined until Clerk knows, null when signed out. */
    currentId: () => string | null | undefined;
    onChange: (listener: () => void) => () => void;
    getToken: (options: { skipCache: boolean }) => Promise<string | null>;
  };
  network: {
    isOnline: () => boolean;
    /** The network is back, or the person is. */
    onWake: (listener: () => void) => () => void;
  };
  /** A token came after Convex was told there is none: it has to ask again. */
  onLateToken: () => void;
};

/** Clerk's server understood and said no, e.g. the session has expired or was ended elsewhere. */
function isRefusal(error: unknown) {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status < 500 && ![408, 425, 429].includes(status);
}

/** Whether the token names another session. A token from a template may name none. */
function isForAnother(token: string, sessionId: string) {
  try {
    const { sid } = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof sid === "string" && sid !== sessionId;
  } catch {
    return false;
  }
}

export function createSessionToken({ sessionId, session, network, onLateToken }: SessionTokenOptions) {
  let hasHadToken = false;
  /** Ends the request before: Convex only listens to its latest one */
  let endLast = () => {};

  const isOver = () => {
    const id = session.currentId();
    return id !== undefined && id !== sessionId;
  };

  /** Convex's `fetchAccessToken`: a token of this session, or null once it's over. */
  const fetch = ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
    endLast();
    // Before anything listens: Clerk calls a new listener at once
    if (isOver()) return Promise.resolve(null);
    return new Promise<string | null>((resolve) => {
      let isAnswered = false;
      let hasEnded = false;
      let pending = 0;
      let failures = 0;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let patience: ReturnType<typeof setTimeout> | undefined;

      const answer = (token: string | null) => {
        isAnswered = true;
        clearTimeout(patience);
        resolve(token);
      };
      const end = (token: string | null = null) => {
        if (hasEnded) return;
        hasEnded = true;
        clearTimeout(retry);
        stops.forEach((stop) => stop());
        answer(token);
      };

      const attempt = async (skipCache: boolean) => {
        if (isOver()) return end();
        if (hasEnded || pending === MAX_PENDING) return;
        clearTimeout(retry);
        pending++;
        const result = await session.getToken({ skipCache }).then(
          (token) => ({ token, isRefused: false }),
          (error: unknown) => ({ token: null, isRefused: isRefusal(error) })
        );
        pending--;
        if (hasEnded) return;
        // The person may have changed while Clerk was answering
        if (isOver()) return end();
        if (result.token && !isForAnother(result.token, sessionId)) {
          if (isAnswered) {
            end();
            return onLateToken();
          }
          hasHadToken = true;
          return end(result.token);
        }
        // Clerk ends the session itself after a refusal. If it doesn't, keep
        // trying behind Convex's back rather than leave the person signed out.
        if (result.isRefused) answer(null);
        if (pending > 0) return;
        retry = setTimeout(() => void attempt(true), TRY_AGAIN_MS[Math.min(failures++, TRY_AGAIN_MS.length - 1)]);
      };

      const waitForFirst = () => {
        patience = setTimeout(() => (network.isOnline() ? answer(null) : waitForFirst()), FIRST_TOKEN_MS);
      };

      const stops = [
        session.onChange(() => {
          if (isOver()) end();
        }),
        network.onWake(() => {
          failures = 0;
          void attempt(true);
        }),
      ];
      endLast = end;
      if (!hasHadToken) waitForFirst();
      void attempt(forceRefreshToken);
    });
  };

  return { fetch, stop: () => endLast() };
}
