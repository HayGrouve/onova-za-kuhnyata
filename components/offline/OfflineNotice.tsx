"use client";

import { CloudOff } from "lucide-react";
import { useIsOffline } from "@/hooks/use-online";
import { cn } from "@/lib/utils";

/** The line itself, for a page that has more to say than `OfflineNotice`. */
export function NoticeLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm">
      <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/** "Няма връзка." and what that means here; nothing at all with a connection. */
export function OfflineNotice({ children, className }: { children: React.ReactNode; className?: string }) {
  const isOffline = useIsOffline();
  return (
    // Always there, so screen readers hear it appear
    <div role="status" className={cn(isOffline && className)}>
      {isOffline && <NoticeLine>Няма връзка. {children}</NoticeLine>}
    </div>
  );
}
