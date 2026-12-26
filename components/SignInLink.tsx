"use client";

import { usePathname } from "next/navigation";
import { signInHref } from "@/lib/sign-in-redirect";

/** The query as it is now: home changes it without telling the router. */
function addQuery({ currentTarget }: React.SyntheticEvent<HTMLAnchorElement>) {
  currentTarget.href = signInHref(window.location.pathname + window.location.search);
}

/**
 * Signs in and comes back to this address, search and portions included. The
 * query is added when the link is used: asking the router for it would keep
 * static pages from being prerendered. A plain link, because it leads to
 * another site.
 */
export function SignInLink(props: Omit<React.ComponentProps<"a">, "href">) {
  return (
    <a
      {...props}
      href={signInHref(usePathname())}
      onClick={addQuery}
      // A new tab, by the middle button or the menu, comes without a click
      onPointerDown={addQuery}
      onContextMenu={addQuery}
    />
  );
}
