"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth, useClerk } from "@clerk/nextjs";
import { createSessionToken } from "@/lib/session-token";

const network = {
  isOnline: () => navigator.onLine,
  onWake: (listener: () => void) => {
    const onVisible = () => {
      if (document.visibilityState === "visible") listener();
    };
    window.addEventListener("online", listener);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", listener);
      document.removeEventListener("visibilitychange", onVisible);
    };
  },
};

const signedOut = async () => null;

/**
 * Clerk's session for `ConvexProviderWithAuth`. Does what `convex/react-clerk`
 * does, but a lost connection doesn't sign anybody out; see lib/session-token.ts.
 */
export function useSessionToken() {
  const clerk = useClerk();
  const { isLoaded, isSignedIn, sessionId, orgId, orgRole } = useAuth();
  const [lateTokens, setLateTokens] = useState(0);

  const token = useMemo(() => {
    if (!sessionId) return null;
    // Clerk's Convex integration puts `aud` in every token; without it there's a template
    let isIntegrated = false;
    return createSessionToken({
      sessionId,
      session: {
        // Undefined also for a moment while Clerk moves to another session
        currentId: () => (clerk.session === undefined ? undefined : (clerk.session?.id ?? null)),
        onChange: (listener) => clerk.addListener(listener),
        getToken: async ({ skipCache }) => {
          const session = clerk.session;
          if (!session) return null;
          isIntegrated ||= (session.lastActiveToken?.jwt?.claims as { aud?: unknown } | undefined)?.aud === "convex";
          return await session.getToken(isIntegrated ? { skipCache } : { template: "convex", skipCache });
        },
      },
      network,
      onLateToken: () => setLateTokens((n) => n + 1),
    });
    // A new function makes Convex ask again: for another session or role, and for a late token
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clerk, sessionId, orgId, orgRole, lateTokens]);

  useEffect(() => () => token?.stop(), [token]);

  const fetchAccessToken = token?.fetch ?? signedOut;
  return useMemo(
    () => ({ isLoading: !isLoaded, isAuthenticated: isSignedIn ?? false, fetchAccessToken }),
    [isLoaded, isSignedIn, fetchAccessToken]
  );
}
