// Reading a page in the encoding it was written in. Older Bulgarian sites are
// often in windows-1251, which read as UTF-8 is only question marks.

import { charsetIn, declaredCharset } from "./pageHtml";

/** The declaration is somewhere at the top; browsers look at 1024 bytes, some pages need more. */
const HEAD_BYTES = 4096;

function decoderFor(label: string | undefined) {
  try {
    return label ? new TextDecoder(label.trim()) : null;
  } catch {
    return null; // an encoding nobody knows
  }
}

/** What the page says about itself: `<meta charset>`, the older `http-equiv`, or an XML declaration. */
function declaredInPage(bytes: Uint8Array): string | undefined {
  const head = new TextDecoder("windows-1252").decode(bytes.subarray(0, HEAD_BYTES));
  const label = declaredCharset(head) ?? /^\s*<\?xml[^>]+encoding\s*=\s*["']([\w:.-]+)/i.exec(head)?.[1];
  // It was readable byte by byte, so it can't be that
  return label && /^utf-?16/i.test(label) ? "utf-8" : label;
}

/** Whether more of the letters outside ASCII are broken than whole; a real UTF-8 page has a broken one at most here and there. */
function isMostlyNotUtf8(bytes: Uint8Array) {
  const text = new TextDecoder("utf-8").decode(bytes);
  let broken = 0;
  let whole = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0xfffd) broken++;
    else if (code > 0x7f) whole++;
  }
  return broken > whole;
}

/**
 * The text of a page. Like in a browser, a byte order mark comes first, then
 * the server's `Content-Type`, then what the page declares. A page that says
 * nothing is UTF-8 if it can be, otherwise windows-1251. Unlike in a browser,
 * one that says UTF-8 and mostly isn't is looked at the same way: many servers
 * say it about every page.
 */
export function decodePage(buffer: ArrayBuffer, contentType: string): string {
  const bytes = new Uint8Array(buffer);
  const mark =
    bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
      ? "utf-8"
      : bytes[0] === 0xff && bytes[1] === 0xfe
        ? "utf-16le"
        : bytes[0] === 0xfe && bytes[1] === 0xff
          ? "utf-16be"
          : undefined;
  const declared =
    decoderFor(mark) ??
    decoderFor(charsetIn(contentType)) ??
    decoderFor(declaredInPage(bytes));
  if (declared && !(declared.encoding === "utf-8" && !mark && isMostlyNotUtf8(bytes))) return declared.decode(bytes);
  const inPage = decoderFor(declaredInPage(bytes));
  if (declared && inPage && inPage.encoding !== "utf-8") return inPage.decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const cyrillic = new TextDecoder("windows-1251").decode(bytes);
    // Western accents come one at a time ("café"), Cyrillic letters in words
    const words = cyrillic.match(/[\u0400-\u04ff]+/g) ?? [];
    const isCyrillic = words.filter((word) => word.length > 1).length * 2 >= words.length;
    return isCyrillic ? cyrillic : new TextDecoder("windows-1252").decode(bytes);
  }
}
