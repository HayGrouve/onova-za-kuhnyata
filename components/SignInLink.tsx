"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signInHref } from "@/lib/sign-in-redirect";

// What comes just before a link is opened, in this tab or another
const BEFORE_USE = ["pointerdown", "focusin", "keydown"];

function subscribe(check: () => void) {
  BEFORE_USE.forEach((type) => window.addEventListener(type, check, true));
  return () => BEFORE_USE.forEach((type) => window.removeEventListener(type, check, true));
}

/**
 * Signs in and comes back to this address, search and portions included. The
 * query is read in the browser: asking the router for it would keep static
 * pages from being prerendered.
 */
export function SignInLink(props: Omit<React.ComponentProps<typeof Link>, "href">) {
  const pathname = usePathname();
  const address = useSyncExternalStore(
    subscribe,
    () => window.location.pathname + window.location.search,
    () => pathname
  );
  // Not prefetched: it leads to another site
  return <Link {...props} href={signInHref(address)} prefetch={false} />;
}
