const CACHE = "krikbuzz-shell-v1"
const shell = [
  "/",
  "/style.css",
  "/app.js",
  "/inter.woff2",
  "/icons.js",
  "/ground.webp",
  "/icon.svg",
  "/manifest.webmanifest",
  "/icon192.png",
  "/icon512.png",
]
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(shell))
      .then(() => self.skipWaiting()),
  ),
)
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("krikbuzz-shell-") && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
)
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== "GET" || u.origin !== location.origin || !shell.includes(u.pathname)) return
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok && !r.redirected) {
          const copy = r.clone()
          caches.open(CACHE).then((c) => c.put(u.pathname, copy))
        }
        return r
      })
      .catch(() => caches.match(u.pathname)),
  )
})
function alertWicket(d) {
  return self.registration.showNotification("Krikbuzz · Wicket!", {
    body: d.body,
    icon: "/icon192.png",
    tag: "wicket-" + d.seq,
  })
}
self.addEventListener("push", (e) => e.waitUntil(alertWicket(e.data.json())))
self.addEventListener("message", (e) => {
  if (e.data?.wicket) e.waitUntil(alertWicket(e.data))
})
self.addEventListener("notificationclick", (e) => {
  e.notification.close()
  e.waitUntil(
    self.clients
      .matchAll({ type: "window" })
      .then((list) => (list[0] ? list[0].focus() : self.clients.openWindow("/"))),
  )
})
