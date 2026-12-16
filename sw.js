// 앱을 홈 화면에 설치할 수 있게 하고, 인터넷이 끊겨도 마지막으로 받은 화면을 보여 주는 파일.
// 항상 새로 받아 오되, 4초 안에 안 오면 저장해 둔 것을 먼저 보여 줌.
const CACHE = "flight-v11";
const SHELL = ["./", "index.html", "guides.json", "hotels.json", "prices.json", "deals.json", "manifest.webmanifest", "icon-192.png", "icon-512.png", "geo.json"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  const key = u.pathname.endsWith(".json") ? new Request(u.origin + u.pathname) : e.request; // 주소 뒤 꼬리표가 달라도 같은 파일로 저장
  const net = fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(key, c)); } return r; });
  const saved = () => caches.match(key).then(m => m || (e.request.mode === "navigate" ? caches.match("index.html") : undefined));
  const late = new Promise(res => setTimeout(() => saved().then(m => m && res(m)), 4000));
  e.respondWith(Promise.race([net, late]).catch(() => saved().then(m => m || Response.error())));
});
