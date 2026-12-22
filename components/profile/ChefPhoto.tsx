"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";

/** The first letters of a chef's first two names; "" when there are none. */
export function initials(name: string) {
  return name
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** A chef's photo, or their initials without one. Decorative: the name is next to it. */
export function ChefPhoto({ name, url, className }: { name: string; url?: string; className?: string }) {
  const [broken, setBroken] = useState<string>();
  return (
    <div
      aria-hidden
      className={cn(
        "relative flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted font-display text-3xl font-bold text-muted-foreground",
        className
      )}
    >
      {url && url !== broken ? (
        <Image
          src={url}
          alt=""
          fill
          sizes="96px"
          className="object-cover"
          unoptimized
          referrerPolicy="no-referrer"
          onError={() => setBroken(url)}
        />
      ) : (
        initials(name)
      )}
    </div>
  );
}
