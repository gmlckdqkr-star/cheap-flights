// 하루 세 번 GitHub Actions가 실행하는 가격 갱신 스크립트.
// Travelpayouts(Aviasales) 가격 자료에서 노선별 최근 최저 왕복가를 받아 prices.json, deals.json을 고친다.
// 필요한 것: 저장소 비밀값 TP_TOKEN (Travelpayouts 프로필 > API token).
import { readFile, writeFile } from "node:fs/promises";

const TOKEN = process.env.TP_TOKEN || "";
const API = "https://api.travelpayouts.com";
const CUR = "krw";
const STALE_DAYS = 10; // 이만큼 지나도록 새 값이 없으면 가격을 비운다
const DEAL_PCT = 25;   // 기록용 특가 기준(앱에서는 사용자가 정한 기준을 따로 씀)

// 여행지 → 도착 도시 코드(앞에서부터 차례로 시도)
const DEST = {
  tokyo:["TYO"], osaka:["OSA","KIX"], fukuoka:["FUK"], taipei:["TPE"], hongkong:["HKG"], danang:["DAD"],
  bangkok:["BKK"], larnaca:["LCA"], sapporo:["SPK","CTS"], okinawa:["OKA"], nagoya:["NGO"], shanghai:["SHA","PVG"],
  beijing:["BJS","PEK"], qingdao:["TAO"], macau:["MFM"], ulaanbaatar:["ULN","UBN"], nhatrang:["NHA","CXR"],
  hanoi:["HAN"], hochiminh:["SGN"], phuquoc:["PQC"], phuket:["HKT"], chiangmai:["CNX"], cebu:["CEB"],
  manila:["MNL"], boracay:["KLO","MPH"], bali:["DPS"], singapore:["SIN"], kualalumpur:["KUL"], kotakinabalu:["BKI"],
  guam:["GUM"], saipan:["SPN"], paris:["PAR"], london:["LON"], rome:["ROM"], barcelona:["BCN"], prague:["PRG"],
  istanbul:["IST"], zurich:["ZRH"], losangeles:["LAX"], newyork:["NYC"], honolulu:["HNL"], lasvegas:["LAS"],
  vancouver:["YVR"], sydney:["SYD"], auckland:["AKL"], kagoshima:["KOJ"], kumamoto:["KMJ"], matsuyama:["MYJ"],
  zhangjiajie:["DYG"], xian:["SIA","XIY"], chengdu:["CTU","TFU"], dalian:["DLC"], kaohsiung:["KHH"], vientiane:["VTE"],
  siemreap:["SAI","REP"], clark:["CRK"], bohol:["TAG"], penang:["PEN"], maldives:["MLE"], dubai:["DXB"],
  brisbane:["BNE"], melbourne:["MEL"], frankfurt:["FRA"], madrid:["MAD"], amsterdam:["AMS"], vienna:["VIE"],
  budapest:["BUD"], sanfrancisco:["SFO"], seattle:["SEA"], toronto:["YTO","YYZ"],
  // 국내선
  jejudo:["CJU"], busan:["PUS"], yeosu:["RSU"], pohang:["KPO"],
};
const DOMESTIC = new Set(["jejudo","busan","yeosu","pohang"]);
const AIR = {KE:"대한항공",OZ:"아시아나항공",LJ:"진에어",TW:"티웨이항공","7C":"제주항공",BX:"에어부산",ZE:"이스타항공",RS:"에어서울",YP:"에어프레미아",
  JL:"일본항공",NH:"ANA",MM:"피치",GK:"젯스타재팬",ZG:"ZIPAIR",CI:"중화항공",BR:"에바항공",JX:"스타럭스",CX:"캐세이퍼시픽",UO:"홍콩익스프레스",
  VJ:"비엣젯",VN:"베트남항공",TG:"타이항공",PR:"필리핀항공","5J":"세부퍼시픽",SQ:"싱가포르항공",TR:"스쿠트",MH:"말레이시아항공",D7:"에어아시아X",AK:"에어아시아",
  GA:"가루다인도네시아",UA:"유나이티드항공",DL:"델타항공",AA:"아메리칸항공",AC:"에어캐나다",HA:"하와이안항공",AF:"에어프랑스",KL:"KLM",LH:"루프트한자",
  BA:"영국항공",TK:"터키항공",EK:"에미레이트",QR:"카타르항공",EY:"에티하드",QF:"콴타스",NZ:"에어뉴질랜드",MU:"중국동방항공",CA:"중국국제항공",CZ:"중국남방항공",
  OM:"미아트몽골항공",QH:"뱀부항공",FD:"타이에어아시아",AY:"핀에어",LX:"스위스항공",OS:"오스트리아항공",LO:"LOT폴란드항공",ET:"에티오피아항공",
  WE:"파라타항공",SC:"산둥항공",FM:"상하이항공",MF:"샤먼항공","9C":"춘추항공",GS:"톈진항공",HO:"준야오항공",QW:"칭다오항공","3U":"쓰촨항공",ZH:"선전항공",HU:"하이난항공",
  HX:"홍콩항공",IT:"타이거에어 타이완","9G":"선푸꾸옥항공",VZ:"타이비엣젯",M0:"에어로몽골리아",T5:"투르크메니스탄항공",SK:"스칸디나비아항공",DV:"스캇항공",KC:"에어아스타나",
  AS:"알래스카항공",WS:"웨스트젯",JQ:"젯스타",AI:"에어인디아"};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, "0");
const today = new Date();
const TODAY = new Date(today.getTime() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
const MINDAY = new Date(Date.parse(TODAY) + 2 * 864e5).toISOString().slice(0, 10); // 이틀 뒤부터 출발만
const daysAgo = s => s ? (Date.parse(TODAY) - Date.parse(String(s).slice(0, 10))) / 864e5 : 1e9;
let calls = 0, fails = 0;
const nights = (a, b) => (Date.parse(String(b).slice(0, 10)) - Date.parse(String(a).slice(0, 10))) / 864e5;
let minNights = 2; // 국내선은 1박부터
const okTrip = (a, b) => { const n = nights(a, b); return n >= minNights && n <= 30; };

async function get(path, params) {
  const u = new URL(API + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, v);
  for (let t = 0; t < 3; t++) {
    calls++;
    try {
      const r = await fetch(u, { headers: { "X-Access-Token": TOKEN, "Accept-Encoding": "gzip" }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { await sleep(2000 * (t + 1)); continue; }
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error("token"), { fatal: true });
      if (!r.ok) { fails++; return null; }
      return await r.json();
    } catch (e) { if (e.fatal) throw e; await sleep(1000); }
  }
  fails++; return null;
}

const md = iso => { const d = String(iso || "").slice(0, 10).split("-"); return d.length === 3 ? `${+d[1]}/${+d[2]}` : ""; };
const stopsTxt = n => n == null ? "" : n === 0 ? "직항" : `${n}회 경유`;
const airTxt = c => (c && AIR[c]) || c || "";

// 가장 싼 왕복 1건 (출발일 제한 없이)
async function cheapest(origin, codes) {
  for (const dest of codes) {
    const j = await get("/aviasales/v3/prices_for_dates", { origin, destination: dest, currency: CUR, one_way: "false", sorting: "price", limit: 30, market: "kr" });
    await sleep(250);
    const rows = (j && Array.isArray(j.data) ? j.data : []).filter(x => x && x.price > 0 && x.departure_at && x.return_at && String(x.departure_at).slice(0, 10) >= MINDAY && okTrip(x.departure_at, x.return_at));
    if (rows.length) return { dest, row: rows[0], cur: String(j.currency || CUR).toUpperCase() };
  }
  return null;
}
// 달마다 가장 싼 값 (1년 흐름). 날짜까지 같이 남겨서 앱에서 고른 날짜 안의 제일 싼 값을 찾는다
async function byMonth(origin, dest) {
  const j = await get("/aviasales/v3/grouped_prices", { origin, destination: dest, currency: CUR, group_by: "month", one_way: "false", market: "kr" });
  await sleep(250);
  const d = j && j.data && typeof j.data === "object" ? j.data : {};
  return Object.entries(d).map(([k, v]) => ({ m: k.slice(0, 7), v: v || {} })).filter(x => /^\d{4}-\d{2}$/.test(x.m) && +x.v.price > 0).sort((a, b) => a.m < b.m ? -1 : 1);
}
function monthList(rows) { // 앱이 쓰는 달별 값: 출발·귀국 날짜가 있고 아직 안 지난 것만
  return rows.filter(x => x.v.departure_at && x.v.return_at && String(x.v.departure_at).slice(0, 10) >= MINDAY && okTrip(x.v.departure_at, x.v.return_at))
    .map(x => ({ m: x.m, price: Math.round(+x.v.price), da: String(x.v.departure_at).slice(0, 10), db: String(x.v.return_at).slice(0, 10),
      dates: `${md(x.v.departure_at)}~${md(x.v.return_at)}`, airline: airTxt(x.v.airline), stops: stopsTxt(Math.max(x.v.transfers ?? 0, x.v.return_transfers ?? 0)) }));
}
// 비즈니스석 최근 값
async function business(origin, codes) {
  for (const dest of codes) {
    const j = await get("/aviasales/v3/get_latest_prices", { origin, destination: dest, currency: CUR, trip_class: 1, one_way: "false", period_type: "year", sorting: "price", limit: 30, market: "kr" });
    await sleep(250);
    const rows = (j && Array.isArray(j.data) ? j.data : []).filter(x => x && x.value > 0 && x.depart_date && x.return_date && x.depart_date >= MINDAY && okTrip(x.depart_date, x.return_date));
    if (rows.length) return { dest, row: rows[0], cur: String(j.currency || CUR).toUpperCase() };
  }
  return null;
}


// 날짜별 값: 앞으로 12달 동안 달마다 받은 왕복 값을 모두 모은다 (가는 날·오는 날을 정확히 고를 때 씀)
// 한 줄 = [오늘부터 며칠 뒤 출발, 몇 박, 값, 경유 수, 항공사 코드]
const MONTHS = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + i, 1)); return d.toISOString().slice(0, 7); });
const dayOff = iso => Math.round((Date.parse(String(iso).slice(0, 10)) - Date.parse(TODAY)) / 864e5);
async function allDates(origin, dest) {
  const best = new Map();
  const res = [];
  for (let i = 0; i < MONTHS.length; i += 4) { // 4달씩 한꺼번에 물어봐서 시간을 줄인다
    res.push(...await Promise.all(MONTHS.slice(i, i + 4).map(m => get("/aviasales/v3/prices_for_dates", { origin, destination: dest, departure_at: m, currency: CUR, one_way: "false", direct: "false", sorting: "price", limit: 1000, market: "kr" }))));
    await sleep(300);
  }
  for (const j of res) {
    for (const x of (j && Array.isArray(j.data) ? j.data : [])) {
      if (!x || !(x.price > 0) || !x.departure_at || !x.return_at) continue;
      const a = String(x.departure_at).slice(0, 10), b = String(x.return_at).slice(0, 10);
      if (a < MINDAY || !okTrip(a, b)) continue;
      const k = a + b, p = Math.round(x.price);
      if (!best.has(k) || best.get(k)[2] > p) best.set(k, [dayOff(a), nights(a, b), p, Math.max(x.transfers ?? 0, x.return_transfers ?? 0), airTxt(x.airline)]);
    }
  }
  return [...best.values()].sort((u, v) => u[0] - v[0] || u[1] - v[1]);
}
const DATES = {};

// 출발 달마다 가장 싼 값: 달별 자료와 날짜별 자료에서 실제로 갈 만한 일정(국내 1박, 해외 2박부터 30박까지)만 모은다
function monthLows(list, rows) {
  const lo = {}, all = {};
  for (const m of list || []) lo[m.m] = Math.min(lo[m.m] ?? Infinity, m.price);
  for (const x of rows || []) { const k = new Date(Date.parse(TODAY) + x[0] * 864e5).toISOString().slice(0, 7); lo[k] = Math.min(lo[k] ?? Infinity, x[2]); (all[k] = all[k] || []).push(x[2]); }
  const mm = {}; // 같은 달에 찾은 값이 8개 이상이면 그 가운데값도 남긴다 [개수, 가운데값]
  for (const [k, v] of Object.entries(all)) if (v.length >= 8) mm[k] = [v.length, v.sort((p, q) => p - q)[Math.floor(v.length / 2)]];
  return { lows: Object.entries(lo).sort((p, q) => p[0] < q[0] ? -1 : 1), mm };
}
function stats(months) { // 세 달치는 있어야 "보통 값"을 말할 수 있다
  if (months.length < 3) return {};
  const v = months.map(x => x[1]), s = v.slice().sort((a, b) => a - b);
  const lo = months.reduce((a, b) => b[1] < a[1] ? b : a), hi = months.reduce((a, b) => b[1] > a[1] ? b : a);
  const mn = k => `${+k.slice(5, 7)}월`;
  return { avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length), low: s[Math.floor(s.length * 0.25)], high: s[Math.ceil(s.length * 0.75) - 1],
    cheapMonth: mn(lo[0]), cheapPrice: lo[1], peakMonth: mn(hi[0]), peakPrice: hi[1] };
}
export function setStats(blk, list, rows) {
  for (const k of [...STAT_KEYS, "seen", "seenAt"]) delete blk[k];
  const { lows, mm } = monthLows(list, rows), st = stats(lows);
  if (st.avg) Object.assign(blk, st, { statsAt: TODAY });
  if (Object.keys(mm).length) blk.mm = mm; else delete blk.mm;
}
// 달별 최저가가 바뀐 날만 적어 둔다 [날짜, 값] (앱에서 "일주일 전보다 얼마 내렸는지" 보여 줄 때 씀)
export function withHist(list, old, oldAt) {
  const by = Object.fromEntries((old || []).map(m => [m.m, m]));
  return list.map(m => {
    const o = by[m.m]; let h = o ? (Array.isArray(o.h) ? o.h.slice() : oldAt ? [[oldAt, o.price]] : []) : [];
    const last = h[h.length - 1];
    if (!last || last[1] !== m.price) { if (last && last[0] === TODAY) h.pop(); const q = h[h.length - 1]; if (!q || q[1] !== m.price) h.push([TODAY, m.price]); }
    return { ...m, h: h.slice(-8) };
  });
}
// 연휴 (앱의 PEAKS와 같은 표)
const PEAKS = [["2026-12-19","2027-01-03"],["2027-02-05","2027-02-09"],["2027-07-17","2027-08-22"],["2027-09-11","2027-09-19"],["2027-12-18","2028-01-02"]];
// 그 시기 보통 값: 달마다 가장 싼 값들의 평균(연휴에 떠나면 조금 높게)과, 같은 달에 찾은 값들의 가운데값 가운데 낮은 쪽. 앱의 season()과 같은 셈법.
export function usualOf(blk, da) {
  const M = String(da).slice(0, 7), hol = PEAKS.some(p => da >= p[0] && da <= p[1]);
  let u = blk.avg ?? null;
  if (u != null && hol) u = Math.max(u, Math.min(blk.high ?? u, Math.round(u * 1.15)));
  const mm = blk.mm && blk.mm[M]; if (mm && (u == null || mm[1] < u)) u = mm[1];
  return u;
}
const STAT_KEYS = ["avg","low","high","cheapMonth","cheapPrice","peakMonth","peakPrice","lowSeason","highSeason","statsAt"];
function sameCurrency(blk, cur) { // 통화가 바뀌거나 예전 자료(KAYAK)면 비교 값을 버린다
  if (blk.source !== "tp") for (const k of [...STAT_KEYS, "seen", "seenAt", "fixedLimit", "pageUpdated"]) delete blk[k];
  if (blk.currency && blk.currency !== cur)
    for (const k of ["avg","low","high","cheapMonth","cheapPrice","peakMonth","peakPrice","lowSeason","highSeason","seen","fixedLimit","pageUpdated","statsAt","mm","months"]) delete blk[k];
  return blk;
}
export function staleOut(blk) {
  if (blk && blk.price != null && (blk.source !== "tp" || daysAgo(blk.priceAt || "2000-01-01") > STALE_DAYS)) { blk.price = null; blk.dates = ""; blk.da = ""; blk.db = ""; }
}

async function main() {
  if (!TOKEN) { console.log("TP_TOKEN 비밀값이 없어요. 저장소 Settings > Secrets and variables > Actions에 TP_TOKEN을 넣어 주세요."); process.exit(0); }
  const P = JSON.parse(await readFile("prices.json", "utf8"));
  const routes = P.routes || {};
  let deals = []; try { deals = JSON.parse(await readFile("deals.json", "utf8")); } catch {}
  if (!Array.isArray(deals)) deals = [];
  let updated = 0;
  for (const [id, codes] of Object.entries(DEST)) {
    const r = routes[id] = routes[id] || {};
    const dom = DOMESTIC.has(id); minNights = dom ? 1 : 2;
    // 서울 출발 이코노미
    const e = await cheapest("SEL", codes);
    const econ = r.econ = r.econ || {};
    if (e) {
      const x = e.row; sameCurrency(econ, e.cur); const oldAt = econ.priceAt; Object.assign(econ, { price: Math.round(x.price), currency: e.cur, da: x.departure_at.slice(0, 10), db: x.return_at.slice(0, 10),
        dates: `${md(x.departure_at)}~${md(x.return_at)}`, airline: airTxt(x.airline), stops: stopsTxt(Math.max(x.transfers ?? 0, x.return_transfers ?? 0)),
        duration: x.duration_to || null, priceAt: TODAY, source: "tp", code: e.dest });
      updated++;
      const list = monthList(await byMonth("SEL", e.dest)), s = await allDates("SEL", e.dest);
      if (list.length) econ.months = withHist(list, econ.months, oldAt);
      if (s.length) (DATES[id] = DATES[id] || {}).s = s;
      if (list.length || s.length) setStats(econ, econ.months, s);
    } else staleOut(econ);
    // 제주 출발 이코노미
    const jj = codes.includes("CJU") ? null : await cheapest("CJU", codes);
    if (jj) {
      const x = jj.row, jeju = sameCurrency(r.jeju = r.jeju || {}, jj.cur), oldAt = jeju.priceAt;
      Object.assign(jeju, { price: Math.round(x.price), currency: jj.cur, da: x.departure_at.slice(0, 10), db: x.return_at.slice(0, 10),
        dates: `${md(x.departure_at)}~${md(x.return_at)}`, airline: airTxt(x.airline), stops: stopsTxt(Math.max(x.transfers ?? 0, x.return_transfers ?? 0)),
        priceAt: TODAY, source: "tp", code: jj.dest });
      const list = monthList(await byMonth("CJU", jj.dest)), s = await allDates("CJU", jj.dest);
      if (list.length) jeju.months = withHist(list, jeju.months, oldAt);
      if (s.length) (DATES[id] = DATES[id] || {}).j = s;
      if (list.length || s.length) setStats(jeju, jeju.months, s);
    } else if (r.jeju) staleOut(r.jeju);
    // 서울 출발 비즈니스
    const b = dom ? null : await business("SEL", codes);
    if (b) {
      const x = b.row, biz = sameCurrency(r.biz = r.biz || {}, b.cur);
      Object.assign(biz, { price: Math.round(x.value), currency: b.cur, da: x.depart_date, db: x.return_date, dates: `${md(x.depart_date)}~${md(x.return_date)}`,
        stops: stopsTxt(x.number_of_changes), airline: biz.source === "tp" ? biz.airline || "" : "", priceAt: TODAY, source: "tp", code: b.dest });
    } else if (r.biz) staleOut(r.biz);
    if (e || jj || b) r.checkedAt = TODAY;
    for (const blk of [r.econ, r.jeju, r.biz]) if (blk) { delete blk.seen; delete blk.seenAt; } // 예전 비교 방식의 기록은 더 쓰지 않는다
    // 기록용 특가: 그 시기 보통 값보다 DEAL_PCT% 이상 싼 일반석
    for (const [kind, blk] of [["econ", r.econ], ["jeju", r.jeju], ["biz", r.biz]]) {
      if (!blk || blk.price == null || blk.priceAt !== TODAY || kind === "jeju") continue;
      const usual = usualOf(blk, String(blk.da));
      if (!usual || blk.price > usual * (1 - DEAL_PCT / 100)) continue;
      const base = `${id}-${kind}-${blk.da}-${blk.db}`, prev = deals.find(d => d.key && d.key.startsWith(base + "-"));
      if (prev && blk.price > prev.price * 0.95) continue;
      const key = `${base}-${blk.price}`;
      deals.unshift({ key, at: TODAY, route: id, cabin: kind === "biz" ? "biz" : "econ", origin: kind === "jeju" ? "jeju" : "seoul", price: blk.price, currency: blk.currency,
        dates: blk.dates, da: blk.da, db: blk.db, airline: blk.airline || "", vsSeason: Math.round((blk.price / usual - 1) * 100) });
    }
  }
  if (updated === 0) { console.log(`새 값을 하나도 받지 못해서 저장하지 않았어요 (요청 ${calls}번, 실패 ${fails}번). 다음 차례에 다시 해요.`); process.exit(1); }
  P.routes = routes; P.updatedAt = new Date().toISOString(); P.source = "travelpayouts";
  await writeFile("prices.json", JSON.stringify(P));
  deals = deals.filter(d => !d.da || d.da >= MINDAY);
  await writeFile("deals.json", JSON.stringify(deals.slice(0, 100)));
  // 날짜별 값은 한 파일로 (오늘 새로 못 받은 곳은 어제 것을 그대로 둔다)
  let old = {}; try { const o = JSON.parse(await readFile("dates.json", "utf8")); if (o && o.routes) old = o.routes; } catch {}
  const out = {};
  // 어제 받은 날짜 목록을 오늘 기준으로 옮기고 지난 날짜는 뺀다
  const shift = (rows, at) => { const g = Math.round(daysAgo(at)); return rows.filter(x => Array.isArray(x) && x[0] - g >= 2).map(x => [x[0] - g, ...x.slice(1)]); };
  for (const id of Object.keys(DEST)) { const d = DATES[id]; if (d) { const o = old[id] && daysAgo(old[id].at) <= STALE_DAYS ? old[id] : {}; out[id] = { at: TODAY, ...(o.s && !d.s ? { s: shift(o.s, o.at) } : {}), ...(o.j && !d.j ? { j: shift(o.j, o.at) } : {}), ...d }; } else if (old[id] && daysAgo(old[id].at) <= STALE_DAYS) out[id] = old[id]; }
  await writeFile("dates.json", JSON.stringify({ updatedAt: new Date().toISOString(), cur: CUR.toUpperCase(), routes: out }));
  console.log(`날짜별 값 ${Object.values(out).reduce((n, d) => n + (d.s || []).length + (d.j || []).length, 0)}줄`);
  console.log(`노선 ${Object.keys(DEST).length}곳 확인, 서울 출발 새 값 ${updated}곳, 요청 ${calls}번, 실패 ${fails}번`);
}
if (process.env.NO_MAIN !== "1") main().catch(e => { console.log(e.fatal ? "TP_TOKEN 값이 맞지 않아요. Travelpayouts 프로필의 API token을 다시 복사해 넣어 주세요." : "실패: " + e.message); process.exit(1); });
