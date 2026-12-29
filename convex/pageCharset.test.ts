import { expect, test } from "vitest";
import { decodePage } from "./pageCharset";

/** Cyrillic text as the older encodings write it. */
function encode(text: string, charset: "windows-1251" | "iso-8859-5" | "koi8-r" | "utf-16le") {
  if (charset === "utf-16le") return new Uint8Array(new Uint16Array([0xfeff, ...[...text].map((c) => c.charCodeAt(0))]).buffer);
  const table = new Map(
    Array.from({ length: 256 }, (_, byte) => [new TextDecoder(charset).decode(new Uint8Array([byte])), byte])
  );
  return new Uint8Array([...text].map((char) => table.get(char)!));
}
const utf8 = (text: string) => new TextEncoder().encode(text);
const page = (head: string) => `<html><head>${head}</head><body>Мусака с кайма</body></html>`;

test("a page is read in the encoding it was written in", () => {
  const meta = '<meta http-equiv="Content-Type" content="text/html; charset=windows-1251">';
  for (const [name, bytes, contentType] of [
    ["the server says it", encode(page(""), "windows-1251"), "text/html; charset=windows-1251"],
    ["the server quotes it", encode(page(""), "windows-1251"), 'text/html;charset="cp1251"'],
    ["the page says it", encode(page(meta), "windows-1251"), "text/html"],
    ["a short meta", encode(page("<meta charset=koi8-r>"), "koi8-r"), "text/html"],
    ["an XML declaration", encode(`<?xml version="1.0" encoding="iso-8859-5"?>${page("")}`, "iso-8859-5"), ""],
    ["nobody says it", encode(page(""), "windows-1251"), "text/html"],
    ["an encoding nobody knows", encode(page(""), "windows-1251"), "text/html; charset=bulgarian"],
    ["the server wrongly says UTF-8", encode(page(""), "windows-1251"), "text/html; charset=utf-8"],
    ["both wrongly say UTF-8", encode(page('<meta charset="utf-8">'), "windows-1251"), "text/html; charset=UTF-8"],
    ["the server wrongly says UTF-8, the page knows better", encode(page("<meta charset=koi8-r>"), "koi8-r"), "text/html; charset=utf-8"],
    ["UTF-8 that says nothing", utf8(page("")), "text/html"],
    ["the server wins over the page", utf8(page(meta)), "text/html; charset=utf-8"],
    ["a byte order mark wins over both", encode(page(meta), "utf-16le"), "text/html; charset=windows-1251"],
    ["a page that can't be the UTF-16 it says", utf8(page('<meta charset="utf-16">')), "text/html"],
  ] as const) {
    expect(decodePage(bytes.buffer as ArrayBuffer, contentType), name).toContain("Мусака с кайма");
  }
});

test("one broken letter doesn't change how a UTF-8 page is read", () => {
  const bytes = new Uint8Array([...utf8("Мусака "), 0xd0, ...utf8(" с кайма")]);
  expect(decodePage(bytes.buffer, "text/html; charset=utf-8")).toBe("Мусака \ufffd с кайма");
});

test("a western page isn't turned into Cyrillic", () => {
  const bytes = new Uint8Array([..."Crème brûlée à la vanille"].map((char) => char.charCodeAt(0)));
  for (const contentType of ["text/html", "text/html; charset=utf-8"]) {
    expect(decodePage(bytes.buffer, contentType)).toBe("Crème brûlée à la vanille");
  }
});
