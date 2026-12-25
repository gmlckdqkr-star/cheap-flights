// 앱을 홈 화면에 설치할 수 있게 하고, 인터넷이 끊겨도 마지막으로 받은 화면을 보여 주는 파일.
// 화면은 새 판을 먼저 받고, 자주 안 바뀌는 파일(여행 정보, 지도, 아이콘)은 저장해 둔 것을 바로 보여 주고 뒤에서 새로 받음. 새 판이 나오면 설치할 때 통째로 새로 받음.
// 가격은 새로 받아 오되, 1.5초 안에 안 오거나 서버가 실패하면 저장해 둔 것을 보여 줌.
const CACHE = "flight-v63";
const SHELL = ["./", "index.html", "guides.json", "hotels.json", "prices.json", "deals.json", "manifest.webmanifest", "icon-192.png", "icon-512.png", "install.html", "qr.png", "geo.json", "yakdo.json", "mio/mio.js", "mio/m/nap.webp", "mio/m/wake.webp", "mio/m/sit.webp", "mio/sleep.webp", "mio/trip.webp"];
const STATIC = /\/(guides|hotels|geo|geo2)\.json$|\.(png|webp|webmanifest)$/;
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== "flight-alert").map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.endsWith("/__alert-cfg")) return;
  const nav = e.request.mode === "navigate";
  const key = u.pathname.endsWith(".json") ? new Request(u.origin + u.pathname) : nav ? new Request(u.origin + u.pathname) : e.request; // 주소 뒤 꼬리표가 달라도 같은 파일로 저장
  let putP = Promise.resolve();
  const net = fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); putP = caches.open(CACHE).then(x => x.put(key, c)).catch(() => {}); } return r; });
  e.waitUntil(net.then(() => putP, () => {}));
  const saved = () => caches.match(key).then(m => m || (nav ? caches.match("index.html") : undefined));
  if (nav) { // 화면은 새 판을 먼저 받고, 3초 안에 안 오거나 인터넷이 없으면 저장해 둔 것을 보여 줌
    const good = net.then(r => r.ok ? r : saved().then(m => m || r));
    const late = new Promise(res => setTimeout(() => saved().then(m => m && res(m)), 3000));
    e.respondWith(Promise.race([good, late]).catch(() => saved().then(m => m || Response.error())));
    return;
  }
  if (STATIC.test(u.pathname)) {
    e.respondWith(saved().then(m => m || net).catch(() => net));
    return;
  }
  const good = net.then(r => r.ok ? r : saved().then(m => m || r));
  let done = false, usedOld = false;
  const late = new Promise(res => setTimeout(() => saved().then(m => { if (m && !done) { usedOld = true; res(m); } }), 1500));
  // 늦게라도 새 값이 오면 열려 있는 화면에 알려서 바꿔 끼우게 함
  e.waitUntil(net.then(async r => { done = true; if (!r.ok || !usedOld || !u.pathname.endsWith(".json")) return; await putP; const c = e.clientId && await clients.get(e.clientId); if (c) c.postMessage({ fresh: u.pathname.split("/").pop() }); }, () => { done = true; }));
  e.respondWith(Promise.race([good, late]).catch(() => saved().then(m => m || Response.error())));
});

// 특가 알림: 새 특가가 있으면 폰 알림을 띄움 (주기적 백그라운드 확인 또는 앱을 열 때)
const AKEY = "./__alert-cfg";
async function getCfg() { const r = await (await caches.open("flight-alert")).match(AKEY); return r ? r.json() : null; }
async function setCfg(v) { await (await caches.open("flight-alert")).put(AKEY, new Response(JSON.stringify(v), { headers: { "Content-Type": "application/json" } })); }
async function checkDeals() {
  const cfg = await getCfg(); if (!cfg || !cfg.on) return;
  let d; try { d = await (await fetch("deals.json?ts=" + Date.now(), { cache: "no-store" })).json(); } catch (e) { return; }
  if (!Array.isArray(d)) return;
  const seen = new Set(cfg.seen || []), names = cfg.names || {}, fav = cfg.fav || [];
  const today = new Date().toISOString().slice(0, 10);
  const fresh = d.filter(x => x && x.key && !seen.has(x.key) && x.origin !== "jeju" && (!x.da || x.da >= today) && (x.vsSeason ?? 0) <= -(cfg.pct || 25) && (cfg.scope !== "fav" || fav.includes(x.route)));
  d.forEach(x => x && x.key && seen.add(x.key)); cfg.seen = [...seen].slice(-500); await setCfg(cfg);
  if (!fresh.length) return;
  const money = x => x.currency === "KRW" ? Number(x.price).toLocaleString("ko-KR") + "원" : x.price + " " + (x.currency || "");
  const body = fresh.slice(0, 3).map(x => `${names[x.route] || x.route} ${money(x)}${x.dates ? " (" + x.dates + ")" : ""}`).join("\n") + (fresh.length > 3 ? `\n외 ${fresh.length - 3}곳` : "");
  await self.registration.showNotification(fresh.length === 1 ? "새 특가가 떴어요" : `새 특가 ${fresh.length}곳`, { body, icon: "icon-192.png", tag: "deals" });
}
self.addEventListener("periodicsync", e => { if (e.tag === "deals") e.waitUntil(checkDeals()); });
self.addEventListener("message", e => { if (e.data === "check-deals") e.waitUntil(checkDeals()); });
self.addEventListener("notificationclick", e => { e.notification.close(); e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(ws => { for (const w of ws) if ("focus" in w) return w.focus(); return clients.openWindow("./"); })); });
