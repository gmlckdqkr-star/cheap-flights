// 가상 폰에서 설치 파일을 깔고 실제로 눌러 본다. 시험용 앱은 이 컴퓨터의 사본(localhost:8080)을 보므로 특가를 마음대로 넣어 볼 수 있다.
// 사용: node android/test/emu.mjs test   (사본으로 모든 기능)
//       node android/test/emu.mjs live   (진짜 주소로 켜지는지, 인터넷이 끊겨도 열리는지)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const MODE = process.argv[2] || "test", LOCAL = MODE !== "live", PKG = "app.ch.eodigalkka", OUT = "emu_out", SITE = "/tmp/site/cheap-flights";
mkdirSync(OUT, { recursive: true });
const adb = (...a) => { try { return execFileSync("adb", a, { maxBuffer: 1e8, timeout: 120000 }).toString().replace(/\r/g, ""); } catch (e) { return String(e.stdout || "") + String(e.stderr || ""); } };
const sh = c => adb("shell", c), sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const log = [];
const ok = (name, v, info = "") => { const l = `${v ? "통과" : "실패"}  ${name}${info !== "" ? "  [" + String(info).slice(0, 300) + "]" : ""}`; console.log(l); log.push(l); if (!v) bad++; };
const shot = n => writeFileSync(`${OUT}/${MODE}-${n}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1e8 }));
const pid = () => sh(`pidof ${PKG}`).trim();
const focus = () => (sh("dumpsys window | grep mCurrentFocus").match(/\{[^}]*\}/g) || []).join(" ");
const ui = () => { sh("uiautomator dump /sdcard/ui.xml"); return sh("cat /sdcard/ui.xml"); };
const tapText = async re => { for (let i = 0; i < 8; i++) { const m = [...ui().matchAll(/<node [^>]*>/g)].map(x => x[0]).find(n => re.test((n.match(/ text="([^"]*)"/) || [])[1] || "") || re.test((n.match(/ content-desc="([^"]*)"/) || [])[1] || "")); if (m) { const b = m.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number); sh(`input tap ${(b[0] + b[2]) >> 1} ${(b[1] + b[3]) >> 1}`); return true; } await sleep(1000); } return false; };
let quietErr = false, ws, seq = 0, wait = new Map();
async function attach() { // 앱 안 화면에 붙어서 값을 읽고 누른다
  try { ws && ws.close(); } catch { }
  for (let i = 0; i < 40; i++) {
    const p = pid();
    if (p) {
      adb("forward", "tcp:9222", `localabstract:webview_devtools_remote_${p}`);
      try {
        const t = (await (await fetch("http://127.0.0.1:9222/json")).json()).find(x => x.type === "page" && /cheap-flights|data:|about/.test(x.url));
        if (t) { ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); ws.onmessage = e => { const d = JSON.parse(e.data); if (wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } }; return; }
      } catch { }
    }
    await sleep(1000);
  }
  throw new Error("앱 화면에 붙지 못함 pid=" + pid());
}
const js = (expr, gesture = true) => new Promise((r, j) => { const id = ++seq; const t = setTimeout(() => j(new Error("답 없음: " + expr.slice(0, 80))), 30000); wait.set(id, d => { clearTimeout(t); if (d.result?.exceptionDetails) { if (!quietErr) console.log("  (화면 오류)", expr.slice(0, 90), d.result.exceptionDetails.exception?.description?.slice(0, 120)); r(null); } else r(d.result?.result?.value); }); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, awaitPromise: true, returnByValue: true, userGesture: gesture } })); });
const until = async (expr, s = 40) => { quietErr = true; try { for (let i = 0; i < s * 2; i++) { const v = await js(expr).catch(() => 0); if (v) return v; await sleep(500); } return false; } finally { quietErr = false; } };
// 화면 코드의 변수는 밖에서 안 보이므로, 사람이 보는 것(글자·단추)과 저장된 설정으로만 확인한다
const READY = "document.readyState==='complete'&&document.querySelectorAll('.card').length>0&&/원/.test(document.querySelector('#pass').innerText)";
const conf = async () => { await sleep(700); return JSON.parse((await js("localStorage.getItem('fa-settings')")) || "{}"); };
const sheetOpen = () => js("document.querySelector('#sheet').classList.contains('open')"), title = () => js("(document.querySelector('#sheetTitle')||{}).textContent||''");
const click = async q => { const v = await js(`(e=>{if(!e)return false;e.click();return true})(document.querySelector(${JSON.stringify(q)}))`); await sleep(1000); return v; };
const openDest = async id => { await js(`mioApp.open('${id}');1`); await sleep(1200); }, closeSheet = async () => { if (await sheetOpen()) await click("[data-close]"); };
const setText = async () => { await closeSheet(); await click("#openSet"); return js("document.querySelector('#sheetBody').innerText"); };
const start = async () => { sh(`am start -W -n ${PKG}/.MainActivity`); await sleep(1500); await attach(); return until(READY, 60); };
const away = async () => { sh("input keyevent HOME"); await sleep(2000); for (let i = 0; i < 12 && pid(); i++) { sh(`am kill ${PKG}`); await sleep(2500); } return pid() === ""; };
let since = 0;
const notes = () => { const d = sh("dumpsys notification --noredact"); const out = []; for (const b of d.split("NotificationRecord(").slice(1)) if (b.includes(`pkg=${PKG}`) && +((b.match(/mUpdateTimeMs=(\d+)/) || [])[1] || 9e15) > since) { const t = b.match(/android\.title=String \(([^\n]*)\)/), x = b.match(/android\.bigText=String \(([\s\S]*?)\)(?=\n\s*(?:android\.|\}|[a-zA-Z]))/); if (t) out.push({ t: t[1], x: x ? x[1] : "" }); } return out; };
const clearNotes = async () => { await sleep(1200); since = +sh("date +%s%3N").trim(); };   // 지금까지의 알림은 세지 않는다
const runJob = async () => { const r = sh(`cmd jobscheduler run -f ${PKG} 1`); await sleep(9000); return r.trim(); };
const jobs = () => (sh("dumpsys jobscheduler").match(new RegExp(`JOB #u0a\\d+/1: \\S+ ${PKG.replace(/\./g, "\\.")}/\\.DealCheck`, "g")) || []).length;
const base = LOCAL ? JSON.parse(readFileSync(`${SITE}/deals.json`, "utf8")) : [];
let dealsNow = base;
const putDeals = d => { dealsNow = d; writeFileSync(`${SITE}/deals.json`, JSON.stringify(d)); };
const mk = (route, price, vs, n) => ({ key: `${route}-test-${n}`, at: "2027-01-01", route, cabin: "econ", origin: "seoul", price, currency: "KRW", dates: "3/9~3/12", da: "2027-03-09", db: "2027-03-12", airline: "시험항공", vsSeason: vs });
const clock = async wantHour => { const h = new Date().getUTCHours(); let off = wantHour - h; if (off > 12) off -= 24; if (off < -11) off += 24; const tz = off === 0 ? "Etc/GMT" : `Etc/GMT${off > 0 ? "-" : "+"}${Math.abs(off)}`; sh(`cmd alarm set-timezone ${tz}`); await sleep(1500); return sh("date +%H").trim(); };

async function common() {
  ok("앱이 켜지고 여행지 카드와 값이 나옴", await start(), await js("document.querySelectorAll('.card').length+'장, '+document.querySelector('#pass').innerText.replace(/\\s+/g,' ').slice(0,80)"));
  await sleep(2500); shot("01-first");
  const t = await setText(); ok("앱으로 열린 것을 알아봄", /설치 파일 1\./.test(t) && !/홈 화면에 설치하기/.test(t) && (await js("document.querySelector('#topInstall').hidden")) === true, (t || "").slice(-90)); await closeSheet();
  await click(".card"); ok("카드를 누르면 여행지 창이 열림", await sheetOpen(), await title()); shot("02-detail");
  sh("input keyevent BACK"); await sleep(1500);
  ok("뒤로 단추를 누르면 창만 닫히고 앱은 그대로", (await sheetOpen()) === false && focus().includes(PKG), focus());
}
async function alertOn(scope) { await setText(); await click(`[data-al=${scope}]`); await sleep(1500); }
async function test() {
  sh(`pm clear ${PKG}`); console.log("시각", await clock(13));
  await common();
  sh("settings put system accelerometer_rotation 0; settings put system user_rotation 1"); await sleep(3000); ok("가로로 돌려도 화면이 그대로", await js("innerWidth>innerHeight&&document.querySelectorAll('.card').length>0")); shot("03-land"); sh("settings put system user_rotation 0"); await sleep(2000);
  await openDest("osaka"); await click("[data-fav=osaka]"); ok("찜하기", (await conf()).fav?.includes("osaka")); await closeSheet();
  await click("[data-sc=domestic]"); await sleep(600); shot("04-domestic"); await click("[data-sc=abroad]");
  await alertOn("all"); shot("05-ask");
  const tapped = await tapText(/^(Allow|허용)$/); await sleep(2500);
  ok("알림 허락 창이 뜨고 허용하면 켜짐", tapped && (await conf()).alert === "all", await js("document.querySelector('#amsg').textContent")); shot("06-on");
  ok("켜졌다는 알림이 폰에 뜸", notes().some(n => n.t === "특가 알림이 켜졌어요"), JSON.stringify(notes()));
  ok("주기 확인이 예약됨", jobs() === 1, jobs()); await closeSheet(); await clearNotes();
  ok("앱을 완전히 닫음", await away(), pid());
  console.log(await runJob()); ok("새 특가가 없으면 조용함", notes().length === 0, JSON.stringify(notes()));
  putDeals([mk("osaka", 123400, -40, 1), ...base]); await runJob();
  let n = notes(); ok("앱을 닫아 둔 채로 새 특가 알림이 옴", n.length === 1 && n[0].t === "새 특가가 떴어요" && /오사카 123,400원 \(3\/9~3\/12\)/.test(n[0].x), JSON.stringify(n));
  sh("cmd statusbar expand-notifications"); await sleep(2500); shot("07-note");
  ok("알림을 누르면 앱이 켜짐", (await tapText(/새 특가가 떴어요/)) && (await sleep(5000), focus().includes(PKG)), focus()); await attach();
  ok("그 여행지가 바로 열림", await until("document.querySelector('#sheet').classList.contains('open')&&/오사카/.test(document.querySelector('#sheetTitle').textContent)", 30), await title()); await sleep(1500); shot("08-open"); await closeSheet();
  await clearNotes(); sh("input keyevent HOME"); await sleep(1500); putDeals([mk("tokyo", 133300, -40, 20), ...dealsNow]); await runJob(); sh("cmd statusbar expand-notifications"); await sleep(2500);
  ok("앱이 뒤에 켜져 있을 때 눌러도 그 여행지가 열림", (await tapText(/새 특가가 떴어요/)) && (await sleep(3000), await attach(), await until("document.querySelector('#sheet').classList.contains('open')&&/도쿄/.test(document.querySelector('#sheetTitle').textContent)", 20)), await title());
  let c = await conf(); ok("껐다 켜도 찜과 알림 설정이 남아 있음", c.fav?.includes("osaka") && c.alert === "all", JSON.stringify(c)); await closeSheet();
  sh("cmd uimode night yes"); await sleep(4000); await attach(); await until(READY); await sleep(1500); shot("09-dark"); ok("폰이 어두운 화면이면 앱도 어둡고, 지난 알림 창이 다시 열리지 않음", (await js("matchMedia('(prefers-color-scheme: dark)').matches")) && (await sheetOpen()) === false); sh("cmd uimode night no"); await sleep(3000);
  await clearNotes(); await away(); await runJob(); ok("같은 특가는 다시 알리지 않음", notes().length === 0, JSON.stringify(notes()));
  putDeals([mk("tokyo", 99000, -10, 2), { ...mk("tokyo", 99000, -50, 3), da: "2020-01-01" }, ...dealsNow]); await runJob(); ok("할인이 작거나 날짜가 지난 것은 알리지 않음", notes().length === 0, JSON.stringify(notes()));
  putDeals([mk("tokyo", 150000, -40, 4), mk("fukuoka", 90000, -35, 5), mk("taipei", 180000, -30, 6), mk("guam", 250000, -30, 7), ...dealsNow]); await runJob(); n = notes(); ok("여러 곳은 한 알림으로 묶음", n.length === 1 && n[0].t === "새 특가 4곳" && /외 1곳/.test(n[0].x), JSON.stringify(n)); await clearNotes();
  console.log("시각", await clock(2)); await clearNotes(); putDeals([mk("osaka", 111100, -45, 8), ...dealsNow]); await away(); await runJob(); ok("밤(새벽 2시)에는 울리지 않음", notes().length === 0, JSON.stringify(notes()));
  console.log("시각", await clock(9)); await away(); await runJob(); n = notes(); ok("아침에 밀린 특가를 알림", n.length === 1 && /111,100원/.test(n[0].x), JSON.stringify(n));
  await start(); await alertOn("fav"); ok("찜한 곳만으로 바꿈", (await conf()).alert === "fav"); await closeSheet(); await clearNotes(); await away();
  putDeals([mk("tokyo", 140000, -40, 9), ...dealsNow]); await runJob(); ok("찜한 곳만: 안 찜한 곳은 조용함", notes().length === 0, JSON.stringify(notes()));
  putDeals([mk("osaka", 105000, -40, 10), ...dealsNow]); await runJob(); n = notes(); ok("찜한 곳만: 찜한 오사카는 알림", n.length === 1 && /오사카/.test(n[0].x), JSON.stringify(n));
  ok("새 판으로 덮어 깔기", /Success/.test(adb("install", "-r", "test2.apk"))); await start(); c = await conf(); ok("덮어 깔아도 찜·알림 설정이 그대로", c.fav?.includes("osaka") && c.alert === "fav" && jobs() === 1, (await setText()).slice(-90)); await closeSheet();
  await openDest("osaka"); const link = await js("(document.querySelector('#sheet a.lnk')||{}).href"); await click("#sheet a.lnk"); await sleep(6000);
  ok("바깥 사이트는 브라우저로 열림", link && /chrome|browser/i.test(focus()), link + " " + focus());
  await start(); if (!(await sheetOpen())) await openDest("osaka"); await click("[data-share]"); await sleep(3500); ok("공유하면 폰의 공유 창이 뜸", /Chooser|Resolver|sharesheet/i.test(focus()), focus()); shot("10-share"); sh("input keyevent BACK"); await sleep(1500);
  await start(); await closeSheet(); await click("#openCond"); await js("(()=>{const d=document.querySelector('#df');d.scrollIntoView({block:'center'});d.showPicker();return 1})()"); await sleep(2500); shot("11-date"); ok("날짜 고르는 창이 뜸", /DatePicker|date_picker|calendar_view|month_view/i.test(ui()), focus()); sh("input keyevent BACK"); await sleep(1500); await closeSheet();
  await away(); await clearNotes(); adb("reboot"); await sleep(15000); adb("wait-for-device"); for (let i = 0; i < 90 && sh("getprop sys.boot_completed").trim() !== "1"; i++) await sleep(2000); await sleep(25000); adb("reverse", "tcp:8080", "tcp:8080"); sh("input keyevent 82");
  ok("폰을 다시 켠 뒤에도 확인이 예약돼 있음(앱은 안 엶)", jobs() === 1, jobs());
  console.log("시각", await clock(13)); putDeals([mk("osaka", 100100, -40, 12), ...dealsNow]); await runJob(); n = notes(); ok("다시 켠 뒤 앱을 안 열어도 알림이 옴", n.some(x => /100,100원/.test(x.x)), JSON.stringify(n));
  sh(`am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:${PKG}`); await sleep(4000); shot("12-icon");
  await start(); await setText(); await click('[data-al=""]'); ok("끄면 확인 예약도 사라짐", jobs() === 0 && (await conf()).alert === "", jobs());
}
// 저절로 오는지: 앱을 닫고 화면을 끈 뒤 아무것도 시키지 않고 기다린다
async function wait_() {
  sh(`pm clear ${PKG}`); sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); console.log("시각", await clock(13)); await start(); await alertOn("all"); ok("알림 켬", (await conf()).alert === "all" && jobs() === 1, jobs());
  await closeSheet(); await sleep(60000); await clearNotes(); ok("앱을 완전히 닫음", await away(), pid()); putDeals([mk("osaka", 101000, -40, 11), ...dealsNow]); sh("input keyevent SLEEP"); const t0 = Date.now(); let got = [];
  while (Date.now() - t0 < 40 * 60e3) { got = notes(); if (got.length) break; await sleep(20000); }
  ok("화면을 끄고 앱을 닫아 두어도 저절로 알림이 옴(시험용 15분 주기)", got.length === 1 && /101,000원/.test(got[0].x), `${Math.round((Date.now() - t0) / 60000)}분 뒤 ${JSON.stringify(got)}`);
}
async function live() {
  sh(`pm clear ${PKG}`); await common();
  ok("진짜 주소를 보고 있음", (await js("location.href")).startsWith("https://gmlckdqkr-star.github.io/cheap-flights/"), await js("location.href"));
  await alertOn("all"); await tapText(/^(Allow|허용)$/); await sleep(2500); ok("알림 켜기", (await conf()).alert === "all" && jobs() === 1); await closeSheet(); await clearNotes(); await away(); console.log(await runJob()); ok("진짜 특가 파일을 확인하고, 이미 본 특가는 조용함", notes().length === 0, JSON.stringify(notes())); await start();
  ok("화면 저장이 준비됨", await until("navigator.serviceWorker.controller&&caches.match('prices.json').then(r=>!!r)", 60));
  sh("am force-stop " + PKG); sh("svc wifi disable; svc data disable; cmd connectivity airplane-mode enable"); await sleep(4000);
  for (let i = 1; i <= 4; i++) { sh("am force-stop " + PKG); await sleep(3000); sh(`am start -W -n ${PKG}/.MainActivity`); await sleep(5000); ok(`끊긴 채 다시 켜기 ${i}`, pid() !== "" && focus().includes(PKG), focus()); }
  ok("인터넷이 끊겨도 마지막 화면이 열림", await start(), await js("document.querySelectorAll('.card').length+'장'")); shot("3-offline");
  sh(`pm clear ${PKG}`); await sleep(4000); console.log(sh(`am start -W -n ${PKG}/.MainActivity`).trim().replace(/\n/g, " / ")); await sleep(5000); shot("4-offline-first"); ok("앱이 앞에 떠 있음", focus().includes(PKG), focus()); let seen = false; for (let i = 0; i < 6 && !(seen = /인터넷에 연결되지 않았어요/.test(ui())); i++) await sleep(1500); ok("처음 켤 때 인터넷이 없으면 안내가 나옴", seen);
  sh("cmd connectivity airplane-mode disable; svc wifi enable; svc data enable"); await sleep(12000); await tapText(/다시 열기/); await sleep(2000); await attach(); ok("연결된 뒤 다시 열기를 누르면 열림", await until(READY, 40));
  sh("input keyevent BACK"); await sleep(1500); ok("첫 화면에서 뒤로 단추를 누르면 앱이 닫힘", !focus().includes(PKG), focus());
  sh("input keyevent HOME"); await sleep(500); 
}
try { console.log("안드로이드", sh("getprop ro.build.version.release").trim(), (sh("dumpsys webviewupdate").match(/Current WebView package[^\n]*/) || [""])[0]); await ({ live, test, wait: wait_ })[MODE](); } catch (e) { ok("시험 도중 멈춤: " + e.message, false); try { shot("fail"); } catch { } }
const died = () => "  종료 기록: " + (sh(`dumpsys activity exit-info ${PKG}`).match(/timestamp=\S+ \S+|reason=[^\n]*|description=[^\n]*/g) || []).slice(0, 24).join(" ") + "\n  " + sh(`logcat -d -b events | grep -E 'am_(kill|proc_died|proc_start|crash|anr|low_memory)|wm_(finish|create|task_removed|restart)' | grep -E '${PKG}|webview' | tail -30`).replace(/\n/g, "\n  ");
if (bad) { console.log(died()); console.log(sh("logcat -d | grep -iE 'webviewupdate|WebViewFactory|ActivityTaskManager: (START|Displayed)|Force stopping|lowmemorykiller' | tail -40")); }
const crash = sh("logcat -d -b crash"); ok("앱이 죽은 기록 없음", !crash.includes(PKG), crash.slice(0, 600));
writeFileSync(`${OUT}/${MODE}-result.txt`, log.join("\n") + "\n"); console.log(bad ? `실패 ${bad}개` : "모두 통과"); process.exit(bad ? 1 : 0);
