"use client";

import { CloudOff } from "lucide-react";
import { useIsOffline } from "@/hooks/use-online";
import { cn } from "@/lib/utils";

/** In place of something that can't load without a connection. */
export function NoConnection({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div role="status" className={cn("mx-auto max-w-md px-6 py-16 text-center", className)}>
      <CloudOff className="mx-auto size-10 text-muted-foreground" aria-hidden />
      <p className="mt-4 font-display text-2xl font-bold">Няма връзка</p>
      <p className="mt-2 text-muted-foreground [&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4">
        {children}
      </p>
    </div>
  );
}

/** `skeleton` while something loads, and `NoConnection` when there's nothing to load it with. */
export function LoadingOrOffline({
  skeleton,
  ...props
}: { skeleton: React.ReactNode } & React.ComponentProps<typeof NoConnection>) {
  return useIsOffline() ? <NoConnection {...props} /> : skeleton;
}
