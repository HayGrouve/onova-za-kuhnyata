"use client";

import { ReactNode, useMemo } from "react";
import { Authenticated, ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { ClerkProvider } from "@clerk/nextjs";
import { UserSync } from "@/components/UserSync";
import { useSessionToken } from "@/hooks/use-session-token";

export default function ConvexClientProvider({
  children,
}: {
  children: ReactNode;
}) {
  const convex = useMemo(() => {
    const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!convexUrl) {
      console.warn(
        "NEXT_PUBLIC_CONVEX_URL not found, using placeholder for build"
      );
      return new ConvexReactClient("https://placeholder.convex.cloud");
    }
    return new ConvexReactClient(convexUrl);
  }, []);

  const clerkKey =
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || "pk_test_placeholder";

  return (
    <ClerkProvider publishableKey={clerkKey}>
      <ConvexProviderWithAuth client={convex} useAuth={useSessionToken}>
        <Authenticated>
          <UserSync />
        </Authenticated>
        {children}
      </ConvexProviderWithAuth>
    </ClerkProvider>
  );
}
