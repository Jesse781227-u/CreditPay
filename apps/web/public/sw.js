// Caches the shell so the site opens on a weak connection, and shows push notifications.
// API calls are never cached.
const CACHE = "creditpay-web-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(["/", "/wordmark.png", "/mark.png"])));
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
  } else if (/^\/(assets|fonts|icons)\//.test(url.pathname) || /\.(png|jpg)$/.test(url.pathname)) {
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then((fresh) => store(request, fresh))));
  }
});

self.addEventListener("push", (event) => {
  let notice = { title: "CreditPay", body: "", url: "/app" };
  try {
    notice = { ...notice, ...event.data.json() };
  } catch {
    if (event.data) notice.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(notice.title, {
      body: notice.body,
      // The colour logo beside the message, and the status-bar badge: the mark in white on transparent,
      // because Android draws a badge from its shape only (a square icon shows as a plain white square).
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: notice.tag,
      data: { url: notice.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? "/app", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url.startsWith(self.location.origin));
      if (open) return open.navigate(target).then((client) => (client ?? open).focus());
      return self.clients.openWindow(target);
    }),
  );
});
