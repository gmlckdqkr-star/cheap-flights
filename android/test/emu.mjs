// 가상 폰에서 설치 파일을 깔고 실제로 눌러 본다. 시험용 앱은 이 컴퓨터의 사본(localhost:8080)을 보므로 특가를 마음대로 넣어 볼 수 있다.
// 사용: node android/test/emu.mjs test   (사본으로 모든 기능)
//       node android/test/emu.mjs live   (진짜 주소로 켜지는지, 인터넷이 끊겨도 열리는지)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const MODE = process.argv[2] || "test", PKG = "app.ch.eodigalkka", OUT = "emu_out", SITE = "/tmp/site/cheap-flights";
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
let ws, seq = 0, wait = new Map();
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
const js = (expr, gesture = true) => new Promise((r, j) => { const id = ++seq; const t = setTimeout(() => j(new Error("답 없음: " + expr.slice(0, 80))), 30000); wait.set(id, d => { clearTimeout(t); d.result?.exceptionDetails ? r("ERR " + JSON.stringify(d.result.exceptionDetails).slice(0, 300)) : r(d.result?.result?.value); }); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, awaitPromise: true, returnByValue: true, userGesture: gesture } })); });
const until = async (expr, s = 40) => { for (let i = 0; i < s * 2; i++) { const v = await js(expr).catch(() => 0); if (v && !String(v).startsWith("ERR")) return v; await sleep(500); } return false; };
const start = async () => { sh(`am start -W -n ${PKG}/.MainActivity`); await sleep(1500); await attach(); return until("document.readyState==='complete'&&G.length>0&&pLoaded&&document.querySelectorAll('.card').length>0", 60); };
const away = async () => { sh("input keyevent HOME"); await sleep(2000); sh(`am kill ${PKG}`); await sleep(1500); return pid() === ""; };
const notes = () => { const d = sh("dumpsys notification --noredact"); const out = []; for (const b of d.split("NotificationRecord(").slice(1)) if (b.includes(`pkg=${PKG}`)) { const t = b.match(/android\.title=String \(([^\n]*)\)/), x = b.match(/android\.bigText=String \(([\s\S]*?)\)\n/); if (t) out.push({ t: t[1], x: x ? x[1] : "" }); } return out; };
const clearNotes = async () => { sh("service call notification 1"); await sleep(1000); };
const runJob = async () => { const r = sh(`cmd jobscheduler run -f ${PKG} 1`); await sleep(9000); return r.trim(); };
const jobs = () => (sh("dumpsys jobscheduler").match(new RegExp(`JOB #u0a\\d+/1: \\S+ ${PKG.replace(/\./g, "\\.")}/\\.DealCheck`, "g")) || []).length;
const base = MODE === "test" ? JSON.parse(readFileSync(`${SITE}/deals.json`, "utf8")) : [];
let dealsNow = base;
const putDeals = d => { dealsNow = d; writeFileSync(`${SITE}/deals.json`, JSON.stringify(d)); };
const mk = (route, price, vs, n) => ({ key: `${route}-test-${n}`, at: "2027-01-01", route, cabin: "econ", origin: "seoul", price, currency: "KRW", dates: "3/9~3/12", da: "2027-03-09", db: "2027-03-12", airline: "시험항공", vsSeason: vs });
const clock = async wantHour => { const h = new Date().getUTCHours(); let off = wantHour - h; if (off > 12) off -= 24; if (off < -11) off += 24; const tz = off === 0 ? "Etc/GMT" : `Etc/GMT${off > 0 ? "-" : "+"}${Math.abs(off)}`; sh(`cmd alarm set-timezone ${tz}`); await sleep(1500); return sh("date +%H").trim(); };

async function common() {
  ok("앱이 켜지고 여행지 카드가 나옴", await start(), await js("document.querySelectorAll('.card').length+'장, 값 '+pricesAt+', 버전 '+APP_VER"));
  await sleep(2500); shot("1-first");
  ok("앱으로 열린 것을 알아봄(설치 단추 숨김)", await js("!!APK&&standalone()&&document.querySelector('#topInstall').hidden"), await js("APK&&APK.version()"));
  await js("document.querySelector('.card').click()"); await sleep(1500);
  ok("카드를 누르면 여행지 창이 열림", await js("document.querySelector('#sheet').classList.contains('open')"), await js("document.querySelector('#sheetTitle').textContent")); shot("2-detail");
  sh("input keyevent BACK"); await sleep(1500);
  ok("뒤로 단추를 누르면 창만 닫히고 앱은 그대로", !(await js("document.querySelector('#sheet').classList.contains('open')")) && focus().includes(PKG), focus());
}
async function test() {
  sh(`pm clear ${PKG}`);
  console.log("시각", await clock(13));
  await common();
  // 가로로 돌려도
  sh("settings put system accelerometer_rotation 0; settings put system user_rotation 1"); await sleep(3000); ok("가로로 돌려도 화면이 그대로", await js("document.querySelectorAll('.card').length>0")); shot("3-land"); sh("settings put system user_rotation 0"); await sleep(2000);
  // 찜·설정이 남는지
  await js("detail('osaka');document.querySelector('[data-fav=osaka]').click()"); await sleep(1000); sh("input keyevent BACK"); await sleep(800);
  await js("document.querySelector('[data-sc=domestic]').click()"); await sleep(1000); shot("4-domestic"); await js("document.querySelector('[data-sc=abroad]').click()"); await sleep(800);
  // 알림 켜기: 진짜 허락 창을 누른다
  await js("setSheet()"); await sleep(800); await js("document.querySelector('[data-al=all]').click();1"); await sleep(2500); shot("5-ask");
  const tapped = await tapText(/^(Allow|허용)$/); await sleep(2500);
  ok("알림 허락 창이 뜨고 허용하면 켜짐", tapped && await js("settings.alert==='all'&&APK.notifyOn()"), await js("document.querySelector('#amsg').textContent")); shot("6-on");
  ok("켜졌다는 알림이 폰에 뜸", notes().some(n => n.t === "특가 알림이 켜졌어요"), JSON.stringify(notes()));
  ok("주기 확인이 예약됨", jobs() === 1, jobs());
  await clearNotes();
  // 앱을 닫은 채
  ok("앱을 완전히 닫음", await away(), pid());
  console.log(await runJob()); ok("새 특가가 없으면 조용함", notes().length === 0, JSON.stringify(notes()));
  putDeals([mk("osaka", 123400, -40, 1), ...base]); await runJob();
  let n = notes(); ok("앱을 닫아 둔 채로 새 특가 알림이 옴", n.length === 1 && n[0].t === "새 특가가 떴어요" && /오사카 123,400원 \(3\/9~3\/12\)/.test(n[0].x), JSON.stringify(n));
  sh("cmd statusbar expand-notifications"); await sleep(2500); shot("7-note");
  ok("알림을 누르면", await tapText(/새 특가가 떴어요/)); await sleep(3000); await attach(); 
  ok("그 여행지가 바로 열림", await until("document.querySelector('#sheet').classList.contains('open')&&/오사카/.test(document.querySelector('#sheetTitle').textContent)", 40)); await sleep(1500); shot("8-open");
  ok("껐다 켜도 찜이 남아 있음", await js("settings.fav.includes('osaka')&&settings.alert==='all'"));
  await clearNotes(); await away(); await runJob(); ok("같은 특가는 다시 알리지 않음", notes().length === 0, JSON.stringify(notes()));
  putDeals([mk("tokyo", 99000, -10, 2), { ...mk("tokyo", 99000, -50, 3), da: "2020-01-01" }, ...dealsNow]); await runJob(); ok("할인이 작거나 날짜가 지난 것은 알리지 않음", notes().length === 0, JSON.stringify(notes()));
  putDeals([mk("tokyo", 150000, -40, 4), mk("fukuoka", 90000, -35, 5), mk("taipei", 180000, -30, 6), mk("guam", 250000, -30, 7), ...dealsNow]); await runJob(); n = notes(); ok("여러 곳은 한 알림으로 묶음", n.length === 1 && n[0].t === "새 특가 4곳" && /외 1곳/.test(n[0].x), JSON.stringify(n)); await clearNotes();
  // 밤에는 미뤘다가 아침에
  console.log("시각", await clock(2)); putDeals([mk("osaka", 111100, -45, 8), ...dealsNow]); await away(); await runJob(); ok("밤(새벽 2시)에는 울리지 않음", notes().length === 0, JSON.stringify(notes()));
  console.log("시각", await clock(9)); await away(); await runJob(); n = notes(); ok("아침에 밀린 특가를 알림", n.length === 1 && /111,100원/.test(n[0].x), JSON.stringify(n)); await clearNotes();
  // 찜한 곳만
  await start(); await js("setSheet();document.querySelector('[data-al=fav]').click();1"); await sleep(2000); await clearNotes(); await away();
  putDeals([mk("tokyo", 140000, -40, 9), ...dealsNow]); await runJob(); ok("찜한 곳만: 안 찜한 곳은 조용함", notes().length === 0, JSON.stringify(notes()));
  putDeals([mk("osaka", 105000, -40, 10), ...dealsNow]); await runJob(); n = notes(); ok("찜한 곳만: 찜한 오사카는 알림", n.length === 1 && /오사카/.test(n[0].x), JSON.stringify(n)); await clearNotes();
  // 새 파일로 덮어 깔기
  ok("새 판으로 덮어 깔기", /Success/.test(adb("install", "-r", "test2.apk"))); await start(); ok("덮어 깔아도 찜·알림 설정이 그대로", await js("settings.fav.includes('osaka')&&settings.alert==='fav'") && jobs() === 1, await js("APK.version()"));
  // 바깥 링크, 공유
  await js("detail('osaka')"); await sleep(1500); const link = await js("(document.querySelector('#sheet a.lnk')||{}).href"); await js("document.querySelector('#sheet a.lnk').click();1"); await sleep(6000);
  ok("바깥 사이트는 브라우저로 열림", link && !focus().includes(PKG), link + " " + focus()); shot("9-link");
  await start(); await js("detail('osaka');document.querySelector('[data-share]').click();1"); await sleep(3500); ok("공유하면 폰의 공유 창이 뜸", /Chooser|Resolver|sharesheet/i.test(focus()), focus()); shot("10-share"); sh("input keyevent BACK"); await sleep(1000);
  // 날짜 고르기 칸
  await js("close();condSheet();1"); await sleep(1200); await js("(()=>{const d=document.querySelector('#df');d.scrollIntoView({block:'center'});d.showPicker();return 1})()"); await sleep(2500); shot("11-date"); ok("날짜 고르는 창이 뜸", /DatePicker|date_picker|calendar_view|month_view/i.test(ui())); sh("input keyevent BACK"); await sleep(800);
  // 저절로 오는지: 아무것도 시키지 않고 기다린다
  await js("hide();1"); await clearNotes(); await away(); putDeals([mk("osaka", 101000, -40, 11), ...dealsNow]); sh("input keyevent SLEEP"); const t0 = Date.now(); let got = [];
  while (Date.now() - t0 < 32 * 60e3) { got = notes(); if (got.length) break; await sleep(20000); }
  ok("화면을 끄고 앱을 닫아 두어도 저절로 알림이 옴(시험용 15분 주기)", got.length === 1 && /101,000원/.test(got[0].x), `${Math.round((Date.now() - t0) / 60000)}분 뒤 ${JSON.stringify(got)}`);
  sh("input keyevent WAKEUP; wm dismiss-keyguard"); await clearNotes();
  // 폰을 껐다 켠 뒤
  adb("reboot"); await sleep(15000); adb("wait-for-device"); for (let i = 0; i < 90 && sh("getprop sys.boot_completed").trim() !== "1"; i++) await sleep(2000); await sleep(20000); adb("reverse", "tcp:8080", "tcp:8080"); sh("input keyevent 82");
  ok("폰을 다시 켠 뒤에도 확인이 예약돼 있음(앱 안 엶)", jobs() === 1, jobs());
  putDeals([mk("osaka", 100100, -40, 12), ...dealsNow]); await runJob(); n = notes(); ok("다시 켠 뒤 앱을 안 열어도 알림이 옴", n.some(x => /100,100원/.test(x.x)), JSON.stringify(n)); await clearNotes();
  // 끄기
  await start(); await js("setSheet();document.querySelector('[data-al=\"\"]').click();1"); await sleep(1500); ok("끄면 확인 예약도 사라짐", jobs() === 0, jobs());
  // 어두운 화면
  sh("input keyevent BACK"); sh("cmd uimode night yes"); await sleep(4000); await attach(); await until("document.querySelectorAll('.card').length>0"); await sleep(1500); shot("12-dark"); ok("폰이 어두운 화면이면 앱도 어두움", await js("matchMedia('(prefers-color-scheme: dark)').matches")); sh("cmd uimode night no");
}
async function live() {
  sh(`pm clear ${PKG}`); await common();
  ok("새 판(3.30 이상)을 보고 있음", await js("parseFloat(APP_VER)>=3.3&&typeof apkAlert==='function'"), await js("APP_VER+' '+location.href"));
  ok("화면 저장이 준비됨", await until("navigator.serviceWorker.controller&&caches.match('prices.json').then(r=>!!r)", 60));
  sh("am force-stop " + PKG); sh("svc wifi disable; svc data disable; cmd connectivity airplane-mode enable"); await sleep(4000);
  ok("인터넷이 끊겨도 마지막 화면이 열림", await start(), await js("document.querySelectorAll('.card').length+'장'")); shot("3-offline");
  sh(`pm clear ${PKG}`); sh(`am start -W -n ${PKG}/.MainActivity`); await sleep(5000); shot("4-offline-first"); ok("처음 켤 때 인터넷이 없으면 안내가 나옴", /인터넷에 연결되지 않았어요/.test(ui()));
  sh("cmd connectivity airplane-mode disable; svc wifi enable; svc data enable"); await sleep(12000); await tapText(/다시 열기/); await sleep(2000); await attach(); ok("연결된 뒤 다시 열기를 누르면 열림", await until("G.length>0&&pLoaded", 40));
  sh("input keyevent BACK"); await sleep(1500); ok("첫 화면에서 뒤로 단추를 누르면 앱이 닫힘", !focus().includes(PKG), focus());
  sh("input keyevent HOME"); await sleep(500); 
}
try { console.log("안드로이드", sh("getprop ro.build.version.release").trim(), (sh("dumpsys webviewupdate").match(/Current WebView package[^\n]*/) || [""])[0]); await (MODE === "live" ? live() : test()); } catch (e) { ok("시험 도중 멈춤: " + e.message, false); try { shot("fail"); } catch { } }
const crash = sh("logcat -d -b crash"); ok("앱이 죽은 기록 없음", !crash.includes(PKG), crash.slice(0, 600));
writeFileSync(`${OUT}/${MODE}-result.txt`, log.join("\n") + "\n"); console.log(bad ? `실패 ${bad}개` : "모두 통과"); process.exit(bad ? 1 : 0);
