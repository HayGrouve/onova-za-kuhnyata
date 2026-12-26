import { describe, expect, it } from "vitest";
import { isLostLetter, isPaletteKey } from "./palette-keys";

const press = (key: string, code: string, held: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}) => ({
  key,
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...held,
});

describe("isPaletteKey", () => {
  it("is ⌘K or Ctrl+K, also with Caps Lock", () => {
    expect(isPaletteKey(press("k", "KeyK", { metaKey: true }))).toBe(true);
    expect(isPaletteKey(press("K", "KeyK", { ctrlKey: true }))).toBe(true);
  });

  it("is the same key on the Bulgarian layouts", () => {
    expect(isPaletteKey(press("к", "KeyK", { ctrlKey: true }))).toBe(true);
    expect(isPaletteKey(press("н", "KeyK", { ctrlKey: true }))).toBe(true);
    expect(isPaletteKey(press("К", "KeyK", { metaKey: true }))).toBe(true);
    // The letter к on another key is somebody else's shortcut
    expect(isPaletteKey(press("к", "KeyR", { ctrlKey: true }))).toBe(false);
  });

  it("follows the letter where Latin letters have moved", () => {
    // Dvorak: K is on the V key, and the K key types t
    expect(isPaletteKey(press("k", "KeyV", { ctrlKey: true }))).toBe(true);
    expect(isPaletteKey(press("t", "KeyK", { ctrlKey: true }))).toBe(false);
  });

  it("isn't a bare K, another combination or a key without a letter", () => {
    expect(isPaletteKey(press("k", "KeyK"))).toBe(false);
    expect(isPaletteKey(press("k", "KeyK", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isPaletteKey(press("к", "KeyK", { ctrlKey: true, altKey: true }))).toBe(false);
    expect(isPaletteKey(press("Dead", "KeyK", { ctrlKey: true }))).toBe(false);
  });
});

describe("isLostLetter", () => {
  const on = (inField: boolean) => ({ closest: () => (inField ? {} : null) }) as unknown as EventTarget;

  it("is a letter typed outside a text field", () => {
    expect(isLostLetter({ ...press("м", "KeyM"), target: on(false) })).toBe(true);
    expect(isLostLetter({ ...press("m", "KeyM"), target: null })).toBe(true);
    expect(isLostLetter({ ...press("м", "KeyM"), target: on(true) })).toBe(false);
  });

  it("isn't a shortcut or a named key", () => {
    expect(isLostLetter({ ...press("c", "KeyC", { ctrlKey: true }), target: on(false) })).toBe(false);
    expect(isLostLetter({ ...press("Enter", "Enter"), target: on(false) })).toBe(false);
  });
});
