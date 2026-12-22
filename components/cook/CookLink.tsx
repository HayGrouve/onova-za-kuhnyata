"use client";

import Link from "next/link";
import { sayOffline, useIsOffline } from "@/hooks/use-online";

/** A link to cook mode. It needs the server to open, so without a connection it says that and you stay where you are. */
export function CookLink({ onClick, ...props }: React.ComponentProps<typeof Link>) {
  const isOffline = useIsOffline();
  return (
    <Link
      {...props}
      onClick={(e) => {
        onClick?.(e);
        if (!isOffline) return;
        e.preventDefault();
        sayOffline();
      }}
    />
  );
}
