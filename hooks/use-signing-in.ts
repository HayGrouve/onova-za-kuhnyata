"use client";

import { useAuth } from "@clerk/nextjs";
import { useConvexAuth } from "convex/react";

/**
 * True while it isn't known yet whose browser this is, so your own private
 * recipe still looks missing. That includes a sign-in Clerk has and Convex
 * doesn't, e.g. while a phone wakes up without a connection.
 */
export function useSigningIn(): boolean {
  const { isLoaded, isSignedIn } = useAuth();
  const { isLoading, isAuthenticated } = useConvexAuth();
  return isLoading || !isLoaded || (isSignedIn && !isAuthenticated);
}
