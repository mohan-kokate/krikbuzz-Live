export const mime = {
  "/index.html": "text/html; charset=utf-8",
  "/app.js": "application/javascript",
  "/style.css": "text/css",
  "/ground.webp": "image/webp",
  "/icons.js": "application/javascript",
  "/inter.woff2": "font/woff2",
  "/icon.svg": "image/svg+xml",
  "/icon192.png": "image/png",
  "/icon512.png": "image/png",
  "/sw.js": "application/javascript",
  "/manifest.webmanifest": "application/manifest+json",
}
export function asset(path, data) {
  if (!Object.hasOwn(mime, path) || !data) return new Response("Not found", { status: 404 })
  return new Response(data, {
    headers: {
      "content-type": mime[path],
      "cache-control":
        path === "/ground.webp" || path.endsWith(".woff2") ? "public, max-age=86400" : "no-cache",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "content-security-policy":
        "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'",
    },
  })
}
