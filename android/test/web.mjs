// 웹으로 여는 사람에게는 바뀐 것이 없는지: 이 사본을 진짜 주소 이름으로 크롬에서 열어 본다(앱 다리 없이).
// 사용: node android/test/web.mjs <사본 폴더> <이름>
import { spawn, execSync } from "node:child_process"; import https from "node:https"; import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"; import { join, extname } from "node:path";
const DIR = process.argv[2], NAME = process.argv[3], HOST = "gmlckdqkr-star.github.io"; mkdirSync("web_out", { recursive: true });
execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/w.key -out /tmp/w.crt -days 2 -subj /CN=${HOST} 2>/dev/null`);
const T = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };
const srv = https.createServer({ key: readFileSync("/tmp/w.key"), cert: readFileSync("/tmp/w.crt") }, (q, r) => { let p = new URL(q.url, "https://x").pathname.replace(/^\/cheap-flights/, ""); if (p.endsWith("/")) p += "index.html"; const f = join(DIR, p); if (p.includes("..") || !existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { "Content-Type": T[extname(f)] || "text/plain" }); r.end(readFileSync(f)); }).listen(8443);
const ch = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--ignore-certificate-errors", `--host-resolver-rules=MAP ${HOST} 127.0.0.1:8443`, "--remote-debugging-port=9333", `--user-data-dir=/tmp/prof-${NAME}`, "--window-size=412,915", "about:blank"], { stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let bad = 0; const ok = (n, v, i = "") => { console.log(`${v ? "통과" : "실패"}  ${NAME}: ${n}  [${String(i).slice(0, 250)}]`); if (!v) bad++; };
let ver; for (let i = 0; i < 40 && !ver; i++) { await sleep(500); ver = await fetch("http://127.0.0.1:9333/json/version").then(r => r.json()).catch(() => null); }
const page = (await (await fetch("http://127.0.0.1:9333/json")).json()).find(x => x.type === "page");
const con = async u => { const w = new WebSocket(u); await new Promise(r => w.onopen = r); let n = 0; const m = new Map(), ev = []; w.onmessage = e => { const d = JSON.parse(e.data); d.id ? (m.get(d.id)(d), m.delete(d.id)) : ev.push(d); }; return { ev, send: (method, params = {}) => new Promise(r => { m.set(++n, r); w.send(JSON.stringify({ id: n, method, params })); }) }; };
const B = await con(ver.webSocketDebuggerUrl), P = await con(page.webSocketDebuggerUrl);
await B.send("Browser.grantPermissions", { origin: `https://${HOST}`, permissions: ["notifications", "clipboardReadWrite"] });
await P.send("Runtime.enable"); await P.send("Page.enable"); await P.send("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
const js = async x => { const d = await P.send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true, userGesture: true }); return d.result.exceptionDetails ? (console.log("  (화면 오류)", x.slice(0, 80), d.result.exceptionDetails.exception?.description?.slice(0, 120)), null) : d.result.result.value; };
const until = async (x, s = 25) => { for (let i = 0; i < s * 2; i++) { const v = await js(x); if (v) return v; await sleep(500); } return false; };
await P.send("Page.navigate", { url: `https://${HOST}/cheap-flights/` });
const conf = async () => { await sleep(700); return JSON.parse((await js("localStorage.getItem('fa-settings')")) || "{}"); }, click = async q => { const v = await js(`(e=>{if(!e)return false;e.click();return true})(document.querySelector(${JSON.stringify(q)}))`); await sleep(1000); return v; };
const acfg = () => js("caches.open('flight-alert').then(c=>c.match('./__alert-cfg')).then(r=>r?r.json():null).then(c=>JSON.stringify(c&&{on:c.on,scope:c.scope,pct:c.pct,seen:c.seen.length}))").then(x => JSON.parse(x || "null"));
ok("카드와 값이 나옴", await until("document.querySelectorAll('.card').length>0&&/원/.test(document.querySelector('#pass').innerText)"), await js("document.querySelectorAll('.card').length+'장 '+document.querySelector('#pass').innerText.replace(/\\s+/g,' ').slice(0,90)"));
ok("서비스 워커가 붙음", await until("navigator.serviceWorker.getRegistration().then(r=>!!(r&&r.active))")); await sleep(1500);
ok("설치 단추가 보임", (await js("!document.querySelector('#topInstall').hidden&&!window.ChApp")) === true);
await click("#openSet"); const set = await js("document.querySelector('#sheetBody').innerText"); ok("설정 창", /홈 화면에 설치하기/.test(set) && !/설치 파일/.test(set), set.slice(-110).replace(/\n/g, " "));
await click("[data-al=all]"); await sleep(1500); const on = await acfg(); ok("웹 알림 켜기", (await conf()).alert === "all" && on?.on && on.scope === "all" && on.seen > 0, JSON.stringify(on) + await js("document.querySelector('#amsg').textContent"));
ok("켜졌다는 웹 알림", ((await js("navigator.serviceWorker.getRegistration().then(r=>r.getNotifications()).then(n=>n.map(x=>x.title).join())")) || "").includes("켜졌어요"));
await click('[data-al=""]'); ok("웹 알림 끄기", (await conf()).alert === "" && (await acfg())?.on === false);
await click("[data-close]"); await js("mioApp.open('osaka');1"); await sleep(1200); await js("delete Navigator.prototype.share;1"); await click("[data-share]"); ok("공유(복사하거나 글을 보여 줌)", /복사했어요|오사카 왕복/.test(await js("(document.querySelector('#shmsg')||{}).textContent")), await js("(document.querySelector('#shmsg')||{}).textContent")); await click("[data-close]");
await click("[data-sc=domestic]"); ok("국내로 바꾸기", await js("document.documentElement.dataset.scope==='domestic'&&document.querySelectorAll('.card').length>0")); await click("[data-sc=abroad]");
const err = P.ev.filter(e => e.method === "Runtime.exceptionThrown").map(e => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text); ok("화면 오류 없음", !err.length, err.join(" | "));
const s = await P.send("Page.captureScreenshot"); writeFileSync(`web_out/${NAME}.png`, Buffer.from(s.result.data, "base64"));
ch.kill(); srv.close(); process.exit(bad ? 1 : 0);
