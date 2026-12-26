"use client";

// Mounts the ⌘K palette for signed-in users only, so signed-out visitors get
// no code, no listeners and no queries.
import { useEffect, useRef, useState, type ComponentType } from "react";
import { useConvexAuth } from "convex/react";
import { sayOffline } from "@/hooks/use-online";
import { isLostLetter, isPaletteKey } from "@/lib/palette-keys";
import { OPEN_EVENT, searchOf } from "./shared";

/** Lets the page load first; after that ⌘K opens at once, and without a connection too. */
const PRELOAD_MS = 2000;

const load = () => import("./CommandPalette");

export function GlobalCommandPalette() {
  const { isAuthenticated } = useConvexAuth();
  return isAuthenticated ? <PaletteOnDemand /> : null;
}

/** Waits for the first ⌘K or button press. From then on the palette listens itself. */
function PaletteOnDemand() {
  const [opened, setOpened] = useState<{ Palette: ComponentType<{ initialSearch: string }>; search: string }>();
  const isOpened = !!opened;
  // What the palette opens with, while its code is on the way; null when nobody waits for it
  const wanted = useRef<string | null>(null);

  useEffect(() => {
    if (isOpened) return;
    let isGone = false;
    const open = (search: string) => {
      wanted.current = search;
      load()
        .then(({ CommandPalette }) => {
          if (!isGone && wanted.current !== null) setOpened({ Palette: CommandPalette, search: wanted.current });
        })
        .catch(() => {
          if (!isGone && wanted.current !== null) sayOffline();
          wanted.current = null;
        });
    };
    const onKey = (e: KeyboardEvent) => {
      if (isPaletteKey(e)) {
        e.preventDefault();
        // Held down, it isn't a second press
        if (e.repeat) return;
        // Again while it loads: closed before it opened
        if (wanted.current === null) open("");
        else wanted.current = null;
      } else if (wanted.current === null) {
        return;
      } else if (e.key === "Escape") {
        wanted.current = null;
      } else if (e.key === "Backspace") {
        wanted.current = wanted.current.slice(0, -1);
      } else if (isLostLetter(e)) {
        // Typed right after ⌘K: it's meant for the search box
        e.preventDefault();
        wanted.current += e.key;
      }
    };
    const onOpen = (e: Event) => open(searchOf(e));
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    // If it fails, the first press tries again
    const preload = setTimeout(() => void load().catch(() => {}), PRELOAD_MS);
    return () => {
      isGone = true;
      clearTimeout(preload);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [isOpened]);

  return opened ? <opened.Palette initialSearch={opened.search} /> : null;
}
