// The page a recipe was imported from, shown as a link to everyone who can
// read the recipe. Checked on the server when saved and again before linking.

const MAX_LENGTH = 2000;

/** The address in a form safe to link to, or null: http(s) only, no sign-in data in it. */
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
