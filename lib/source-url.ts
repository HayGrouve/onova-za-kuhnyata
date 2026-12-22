// The page a recipe was imported from, shown as a link to everyone who can
// read the recipe. Checked on the server when saved and again before linking.

const MAX_LENGTH = 2000;

// Who sent the visitor there: campaign and click ids
const TRACKING =
  /^(?:utm_.*|(?:fb|g|d|ms|y|tt|tw|li_fat_)clid|gclsrc|[gw]braid|igsh(?:id)?|mc_[ce]id|_ga|_gl|_hs(?:enc|mi)|mkt_tok|ref_(?:src|url))$/i;

// Whose visit it was. Matched as a word inside the name ("access_token",
// "sessionId", "X-Amz-Signature"), so "keyword" and "author" are left alone.
const PRIVATE_WORDS = new Set([
  "token", "key", "sig", "signature", "hmac", "auth", "authorization", "session", "sess", "sessid", "sid", "secret",
  "password", "passwd", "pass", "pwd", "jwt", "otp", "ticket", "nonce", "credential", "credentials", "email",
]);
const PRIVATE_ENDING = /(?:token|(?:api|auth|access|private|secret|session)key|sess(?:ion)?id|signature|hmac|password)$/i;
// Codes that open a page for one subscriber's friends (nytimes.com)
const PRIVATE_NAMES = /^unlocked_article_code$/i;
const EMAIL = /[^\s@]+@[^\s@]+\.\p{L}{2,}/u;

const words = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z\d]+/);

/** Whether a page still opens the same without it, and others shouldn't see it. */
function shouldDrop(part: string): boolean {
  const [rawName, ...rawValue] = part.split("=");
  const decode = (text: string) => {
    try {
      return decodeURIComponent(text.replace(/\+/g, " "));
    } catch {
      return text;
    }
  };
  const name = decode(rawName);
  const value = decode(rawValue.join("="));
  return (
    TRACKING.test(name) ||
    PRIVATE_ENDING.test(name) ||
    PRIVATE_NAMES.test(name) ||
    words(name).some((word) => PRIVATE_WORDS.has(word)) ||
    // A signed token under any other name
    /^eyJ[\w-]+\.[\w-]+\./.test(value) ||
    // Whose link it was, also when encoded twice
    [name, value, decode(value)].some((text) => EMAIL.test(text))
  );
}

/**
 * The address in a form safe to publish, or null: http(s) only, without
 * sign-in data, tracking or tokens. What the page needs (?id=, ?p=) stays
 * exactly as written.
 */
export function cleanSourceUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!/^[^.].*\.[^.]{2,}$/.test(url.hostname)) return null;
  url.username = "";
  url.password = "";
  url.hash = "";
  url.pathname = url.pathname.replace(/;(?:jsessionid|phpsessid|sid)=[^/;]*/gi, "");
  url.search = url.search
    .slice(1)
    .split("&")
    .filter((part) => part && !shouldDrop(part))
    .join("&");
  const clean = url.toString();
  return clean.length <= MAX_LENGTH ? clean : null;
}

/** "https://www.example.bg/musaka" -> "example.bg" */
export function sourceHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
