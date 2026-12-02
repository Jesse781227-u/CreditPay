// Caches the app shell so it opens offline. API calls are never cached.
const CACHE = "creditpay-shell-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(["/", "/mark.png", "/wordmark.png"])));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function store(key, response) {
  if (response.ok) await (await caches.open(CACHE)).put(key, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => store("/", response))
        .catch(() => caches.match("/")),
    );
  } else if (/^\/(assets|fonts|icons)\//.test(url.pathname) || url.pathname.endsWith(".png")) {
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then((fresh) => store(request, fresh))));
  }
});
