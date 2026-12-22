// Service worker of Онова за кухнята. It does one job: the shopping list opens
// without a connection.
//
// What it keeps: the page /shopping-list, which is the same for everyone (the
// list itself is filled in by the browser), and the scripts, styles and fonts
// that page names. What it never touches: other pages' content, Convex, Clerk,
// images, anything that isn't a GET to this site. The list's contents are in
// localStorage, see lib/offline-list.ts.
//
// Pages always come from the network when there is one, so this file can't keep
// an old version of the app alive. Each deployment registers /sw.js?v=<build>,
// which installs a new worker with its own cache; the old cache goes once the
// new page is saved.
const PREFIX = "kuhnyata-";
const CACHE = PREFIX + (new URL(self.location.href).searchParams.get("v") || "0");
const LIST = "/shopping-list";
const STATIC = "/_next/static/";
/** How long a shop's weak signal may take before the saved page opens instead. */
const PATIENCE_MS = 4000;

self.addEventListener("install", () => {
  self.skipWaiting();
});

// The browser requests pages itself and hands us the answer. A page requested
// from in here reaches the server marked as a script's request, and then Clerk
// won't renew its one-minute token but sends a signed-in person to sign-in.
const preload = self.registration.navigationPreload;

self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([preload?.enable(), self.clients.claim()]));
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "save-list-page") event.waitUntil(saveListPage().catch(() => {}));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(STATIC)) {
    // Named after their content, so a saved copy is never out of date
    event.respondWith(fromOurCaches(request).then((saved) => saved || fetch(request)));
  } else if (request.headers.get("RSC")) {
    // Next asking for the next page's data. Without a connection an empty answer
    // makes it open the page the ordinary way, so our "Няма връзка" is shown; a
    // failed request does the same, but as an error in the console.
    event.respondWith(fetch(request).catch(() => new Response(null, { status: 204 })));
  } else if (request.mode === "navigate" && !/^\/sign-(in|up)/.test(url.pathname)) {
    // Old browsers without preload: step in only when there is surely no network
    if (!preload && navigator.onLine) return;
    event.respondWith(url.pathname === LIST ? listPage(event) : fromNetwork(event).catch(offlinePage));
  }
});

// Cook-mode timers show their notification through this worker
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => (windows[0] ? windows[0].focus() : self.clients.openWindow("/")))
  );
});

async function ourCaches() {
  const names = (await caches.keys()).filter((name) => name.startsWith(PREFIX));
  // This version's first
  return names.sort((a, b) => Number(b === CACHE) - Number(a === CACHE));
}

async function fromOurCaches(request) {
  for (const name of await ourCaches()) {
    const saved = await (await caches.open(name)).match(request);
    if (saved) return saved;
  }
  return undefined;
}

async function fromNetwork(event) {
  return (await event.preloadResponse) || fetch(event.request);
}

async function listPage(event) {
  const network = fromNetwork(event);
  // The copy has to be taken before the page starts reading the response
  const kept = network.then((response) => (isListPage(response) ? keep(response.clone()) : undefined));
  event.waitUntil(kept.catch(() => {}));

  const saved = await fromOurCaches(LIST);
  if (!saved) return network.catch(offlinePage);
  const patience = new Promise((resolve) => setTimeout(() => resolve(saved), PATIENCE_MS));
  return Promise.race([network, patience]).catch(() => saved);
}

/** Only the real page: not a redirect to sign-in, an error or somebody's proxy. */
function isListPage(response) {
  return (
    response.status === 200 &&
    response.type === "basic" &&
    !response.redirected &&
    (response.headers.get("content-type") || "").startsWith("text/html")
  );
}

async function saveListPage() {
  if (await (await caches.open(CACHE)).match(LIST)) return;
  const response = await fetch(LIST, {
    credentials: "same-origin",
    cache: "no-store",
    redirect: "manual",
    headers: { Accept: "text/html" },
  });
  if (isListPage(response)) await keep(response);
}

/** Saves the page after everything it needs, so a saved page always opens. */
async function keep(response) {
  const html = await response.text();
  const cache = await caches.open(CACHE);
  const styles = await keepFiles(cache, filesIn(html));
  // Fonts are named in the stylesheets
  for (const { text, url } of styles) {
    const fonts = [...text.matchAll(/url\(["']?([^"')]+\.woff2)/g)].map(([, path]) => new URL(path, url).pathname);
    await keepFiles(cache, new Set(fonts.filter((path) => path.startsWith(STATIC)))).catch(() => {});
  }
  // Just the page: its headers carry this visit's sign-in details
  await cache.put(LIST, new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
  for (const name of await ourCaches()) if (name !== CACHE) await caches.delete(name);
}

function filesIn(html) {
  // Also inside the page's inline data, where quotes are escaped
  return new Set([...html.matchAll(/\/_next\/static\/[^"'\\\s<>)]+/g)].map(([path]) => path.replace(/&amp;/g, "&")));
}

/** Fetches the files not saved yet; returns the stylesheets among all of them. */
async function keepFiles(cache, paths) {
  const styles = [];
  await Promise.all(
    [...paths].map(async (path) => {
      let file = await cache.match(path);
      if (!file) {
        file = (await fromOurCaches(path)) || (await fetch(path));
        if (!file.ok) throw new Error(`${path}: ${file.status}`);
        await cache.put(path, file.clone());
      }
      if (/\.css($|\?)/.test(path)) styles.push({ text: await file.text(), url: new URL(path, self.location.origin) });
    })
  );
  return styles;
}

async function offlinePage() {
  const hasList = Boolean(await fromOurCaches(LIST));
  const html = `<!DOCTYPE html>
<html lang="bg">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Няма връзка | Онова за кухнята</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; min-height: 100dvh; display: grid; place-content: center; padding: 24px; box-sizing: border-box;
  font: 16px/1.5 system-ui, sans-serif; text-align: center; background: Canvas; color: CanvasText; }
h1 { margin: 0 0 8px; font-size: 24px; }
p { margin: 0 0 24px; }
a, button { display: block; width: 100%; box-sizing: border-box; min-height: 48px; margin-top: 12px; padding: 11px 24px;
  border: 1px solid; border-radius: 999px; font: inherit; font-weight: 600; text-decoration: none; background: none; color: inherit; cursor: pointer; }
a { background: CanvasText; color: Canvas; }
</style>
</head>
<body>
<main>
<h1>Няма връзка</h1>
<p>${hasList ? "Списъкът ти за пазаруване работи и така." : "Провери интернета си и опитай пак."}</p>
${hasList ? `<a href="${LIST}">Към списъка</a>` : ""}
<button type="button" onclick="location.reload()">Опитай пак</button>
</main>
</body>
</html>`;
  return new Response(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
