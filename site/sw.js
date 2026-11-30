/* Сказочный домик — работа без интернета (service worker).
   Страницы и файлы сайта: сначала из сети, без сети — из сохранённой копии.
   Сказки (mp3): только те, что пользователь нажал «Скачать», — из кэша skazki-audio.
   Версию меняет скрипт tools/bump-version.py — руками не трогать. */
const SHELL_VERSION = "shell-v27";
const AUDIO_CACHE = "skazki-audio";
const FONT_CACHE = "fonts-v1";
const SHELL = [
  "./", "index.html", "manifest.webmanifest",
  "css/fonts.css", "css/style.css?v=27", "js/data.js?v=27", "audio/manifest.js?v=27", "js/app.js?v=27",
  "icons/icon-192.png", "icons/icon-512.png", "icons/favicon.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL_VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys
      .filter(k => k.startsWith("shell-") && k !== SHELL_VERSION)
      .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === location.origin && (url.pathname.includes("/api/") || url.pathname.includes("/admin/"))) return;   // кабинет и админка — всегда из сети
  if (url.origin === location.origin && url.pathname.endsWith(".mp3")) {
    e.respondWith(audioResponse(req));
    return;
  }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(staleWhileRevalidate(req, FONT_CACHE));
    return;
  }
  if (url.origin === location.origin) {
    e.respondWith(networkFirst(req));
  }
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL_VERSION);
  try {
    const res = await fetch(req);
    if (res.ok && !new URL(req.url).pathname.includes("/tools/")) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req) || await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === "navigate") return (await cache.match("index.html")) || Response.error();
    throw err;
  }
}

async function staleWhileRevalidate(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  const net = fetch(req).then(res => { if (res.ok || res.type === "opaque") cache.put(req, res.clone()); return res; }).catch(() => hit);
  return hit || net;
}

// Скачанная сказка: отдаём из кэша, в том числе кусками (Range) — так работает перемотка без интернета.
async function audioResponse(req) {
  const cache = await caches.open(AUDIO_CACHE);
  const hit = await cache.match(req.url, { ignoreSearch: true });
  if (!hit) return fetch(req);
  const range = req.headers.get("range");
  if (!range) return hit;
  const buf = await hit.arrayBuffer();
  const size = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
  let start = m[1] ? parseInt(m[1], 10) : 0;
  let end = m[2] ? parseInt(m[2], 10) : size - 1;
  if (!m[1] && m[2]) { start = size - parseInt(m[2], 10); end = size - 1; }
  end = Math.min(end, size - 1);
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes",
    },
  });
}
