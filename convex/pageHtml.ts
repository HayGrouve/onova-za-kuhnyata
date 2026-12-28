// Reading the HTML of a page that somebody else wrote. Everything here goes
// over the page once, from beginning to end, so the time it takes grows with
// the page's length and not faster, whatever is in it. The limits are far above
// what a page with a recipe has.

const MAX_TAGS = 100_000;
const MAX_TEXT_CHARS = 500_000;
/** Of one name, e.g. `<meta>`. */
const MAX_NAMED_TAGS = 1000;
const MAX_ATTRIBUTES = 100;
const MAX_CONTENT_CHARS = 20_000;

/** The character for a numeric entity, or nothing for a broken code. */
function fromCode(code: number): string {
  // fromCodePoint throws outside the Unicode range; halves of a pair and NUL
  // would make text the database refuses
  const valid = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
  return valid ? String.fromCodePoint(code) : "";
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", frac12: "½", frac14: "¼", frac34: "¾", deg: "°", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…",
};

export function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n) => fromCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => fromCode(parseInt(n, 16)))
    .replace(/&([a-z]+\d*);/gi, (m, name) => NAMED[name.toLowerCase()] ?? m);
}

/** What is inside these isn't part of the page's text. */
const SKIPPED = ["script", "style", "noscript", "svg", "nav", "footer", "header", "iframe"];
const CLOSINGS = new Map(SKIPPED.map((name) => [name, new RegExp(`</${name}\\s*>`, "gi")]));
CLOSINGS.set("!--", /-->/g);
/** These end a line. */
const LINE_ENDS = new Set(["br", "/p", "/li", "/h1", "/h2", "/h3", "/h4", "/h5", "/h6", "/div"]);

/** The text between the tags, still with entities, one line for each paragraph or list item. */
function betweenTags(html: string): string {
  const parts: string[] = [];
  const unclosed = new Set<string>();
  let at = 0;
  for (let length = 0, tags = 0; length < MAX_TEXT_CHARS && tags < MAX_TAGS; tags++) {
    const open = html.indexOf("<", at);
    const close = open === -1 ? -1 : html.indexOf(">", open);
    if (close === -1) {
      parts.push(html.slice(at));
      break;
    }
    length += open - at;
    const name = /^(?:!--|\/?[a-z\d]*)/i.exec(html.slice(open + 1, Math.min(close, open + 12)))![0].toLowerCase();
    parts.push(html.slice(at, open), LINE_ENDS.has(name) ? "\n" : " ");
    at = close + 1;
    if (CLOSINGS.has(name) && !unclosed.has(name)) {
      const end = endOf(html, name, name === "!--" ? open + 4 : at);
      if (end) at = end.after;
      else unclosed.add(name); // and no other one like it is closed further down
    }
  }
  return parts.join("").slice(0, MAX_TEXT_CHARS);
}

/** Where the element that is open at `from` closes. */
function endOf(html: string, name: string, from: number) {
  const closing = CLOSINGS.get(name)!;
  closing.lastIndex = from;
  const found = closing.exec(html);
  return found && { before: found.index, after: closing.lastIndex };
}

/** A piece of HTML as one line of text. */
export function plainText(html: string): string {
  return decodeEntities(betweenTags(html)).replace(/\s+/g, " ").trim();
}

/** The visible text of a page, line by line. */
export function pageText(html: string): string {
  return decodeEntities(betweenTags(html))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n/g, "\n")
    .trim();
}

type Tag = { attributes: Map<string, string>; end: number };

/** The tags with this name, one after another, with their attributes. */
function* tagsNamed(html: string, name: string): Generator<Tag> {
  const opening = new RegExp(`<${name}(?=[\\s/>])`, "gi");
  // The end of the tag, or an attribute with its value in quotes or without
  const next = /[\s/=]*(?:(>)|([^\s/=<>]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?)/y;
  for (let count = 0; count < MAX_NAMED_TAGS && opening.exec(html); count++) {
    next.lastIndex = opening.lastIndex;
    const attributes = new Map<string, string>();
    for (let i = 0; i < MAX_ATTRIBUTES; i++) {
      const part = next.exec(html);
      if (!part || part[1]) break;
      const [, , attribute, ...values] = part;
      const key = attribute.toLowerCase();
      if (!attributes.has(key)) attributes.set(key, values.find((value) => value !== undefined) ?? "");
      opening.lastIndex = next.lastIndex;
    }
    opening.lastIndex = Math.max(opening.lastIndex, next.lastIndex);
    yield { attributes, end: opening.lastIndex };
  }
}

/** What the page says about itself in `<meta>`, by `property` or `name`; the first one counts. */
export function metaOf(html: string) {
  const contents = new Map<string, string>();
  for (const { attributes } of tagsNamed(html, "meta")) {
    const content = attributes.get("content")?.trim();
    for (const key of [attributes.get("property"), attributes.get("name")]) {
      if (key && content && !contents.has(key.toLowerCase())) contents.set(key.toLowerCase(), content);
    }
  }
  return (key: string): string | undefined =>
    decodeEntities((contents.get(key) ?? "").slice(0, MAX_CONTENT_CHARS)).trim() || undefined;
}

/** The encoding a page declares in a `<meta>`. */
export function declaredCharset(html: string): string | undefined {
  for (const { attributes } of tagsNamed(html, "meta")) {
    const label = attributes.get("charset") ?? charsetIn(attributes.get("content") ?? "");
    if (label) return label;
  }
}

/** The encoding in a `Content-Type`. */
export const charsetIn = (contentType: string) => /charset\s*=\s*["']?([\w:.-]+)/i.exec(contentType)?.[1];

/** The JSON-LD blocks of a page. */
export function* jsonLdOf(html: string): Generator<string> {
  let after = 0;
  for (const { attributes, end } of tagsNamed(html, "script")) {
    if (end < after || attributes.get("type")?.trim().toLowerCase() !== "application/ld+json") continue;
    const closing = endOf(html, "script", end);
    if (!closing) return;
    after = closing.after;
    yield html.slice(end, closing.before);
  }
}
