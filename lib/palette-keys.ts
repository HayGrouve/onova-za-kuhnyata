// Which key presses are for the ⌘K palette.
type Keys = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/** ⌘K / Ctrl+K. On a Cyrillic layout the K key types another letter, on Dvorak K has moved. */
export function isPaletteKey(e: Keys) {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return false;
  return e.key.toLowerCase() === "k" || (e.code === "KeyK" && /^(?!\p{Script=Latin})\p{L}$/u.test(e.key));
}

/** A letter that would go nowhere, because no text field has the focus. */
export function isLostLetter(e: Omit<Keys, "code" | "shiftKey"> & Pick<KeyboardEvent, "target">) {
  if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return false;
  return !(e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]");
}
