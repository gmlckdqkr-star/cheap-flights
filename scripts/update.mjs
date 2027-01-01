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
// 비행이 8시간 이상 걸리는 곳(갈아타는 시간 포함, guides.json의 비행 시간 기준)
const FAR = new Set(["larnaca","paris","london","rome","barcelona","prague","istanbul","zurich","losangeles","newyork","honolulu","lasvegas","vancouver","sydney","auckland",
  "penang","maldives","dubai","brisbane","melbourne","frankfurt","madrid","amsterdam","vienna","budapest","sanfrancisco","seattle","toronto"]);
// 보통 휴가 길이(몇 박부터 몇 박까지). 첫 화면과 특가는 이 길이에서 고른다. 앱은 prices.json의 nr로 같은 값을 쓴다
export const rangeOf = id => DOMESTIC.has(id) ? [1, 8] : FAR.has(id) ? [4, 10] : [2, 8];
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

// 왕복 하나를 한 가지 모양으로: 가는 날, 오는 날, 몇 박, 값, 경유 수, 항공사
const trip = (a, b, p, t1, t2, air, dur) => ({ da: String(a).slice(0, 10), db: String(b).slice(0, 10), n: nights(a, b), p: Math.round(+p), st: t1 == null && t2 == null ? null : Math.max(t1 ?? 0, t2 ?? 0), air: airTxt(air), dur: dur || null });
const inR = (n, nr) => n >= nr[0] && n <= nr[1];
const lowest = ts => ts.reduce((a, b) => !a || b.p < a.p ? b : a, null);
// 같은 날짜는 더 싼 값 하나만
function uniq(ts) { const m = new Map(); for (const t of ts) { const k = t.da + t.db, o = m.get(k); if (!o || t.p < o.p) m.set(k, t); } return [...m.values()]; }
// 날짜별 값 한 줄([며칠 뒤, 몇 박, 값, 경유, 항공사])을 왕복 모양으로. at = 그 줄을 받은 날
export const fromRow = (r, at = TODAY) => { const d = n => new Date(Date.parse(at) + n * 864e5).toISOString().slice(0, 10); return trip(d(r[0]), d(r[0] + r[1]), r[2], r[3], null, r[4]); };
// 가장 싼 왕복 후보들 (출발일 제한 없이, 싼 순서)
async function cheapest(origin, codes) {
  for (const dest of codes) {
    const j = await get("/aviasales/v3/prices_for_dates", { origin, destination: dest, currency: CUR, one_way: "false", sorting: "price", limit: 30, market: "kr" });
    await sleep(250);
    const rows = (j && Array.isArray(j.data) ? j.data : []).filter(x => x && x.price > 0 && x.departure_at && x.return_at && String(x.departure_at).slice(0, 10) >= MINDAY && okTrip(x.departure_at, x.return_at));
    if (rows.length) return { dest, trips: rows.map(x => trip(x.departure_at, x.return_at, x.price, x.transfers, x.return_transfers, x.airline, x.duration_to)), cur: String(j.currency || CUR).toUpperCase() };
  }
  return null;
}
// 달마다 가장 싼 값 (1년 흐름)
async function byMonth(origin, dest) {
  const j = await get("/aviasales/v3/grouped_prices", { origin, destination: dest, currency: CUR, group_by: "month", one_way: "false", market: "kr" });
  await sleep(250);
  const d = j && j.data && typeof j.data === "object" ? j.data : {};
  return Object.values(d).filter(v => v && +v.price > 0 && v.departure_at && v.return_at && String(v.departure_at).slice(0, 10) >= MINDAY && okTrip(v.departure_at, v.return_at))
    .map(v => trip(v.departure_at, v.return_at, v.price, v.transfers, v.return_transfers, v.airline));
}
// 달별 최저: 출발 달마다 가장 싼 왕복 하나. 날짜까지 남겨서 앱에서 고른 날짜 안의 제일 싼 값을 찾는다
function monthList(ts) {
  const by = {}; for (const t of ts) { const m = t.da.slice(0, 7); if (!by[m] || t.p < by[m].p) by[m] = t; }
  return Object.keys(by).sort().map(m => { const t = by[m]; return { m, price: t.p, da: t.da, db: t.db, dates: `${md(t.da)}~${md(t.db)}`, airline: t.air, stops: stopsTxt(t.st) }; });
}
// 비즈니스석 최근 값
async function business(origin, codes) {
  for (const dest of codes) {
    const j = await get("/aviasales/v3/get_latest_prices", { origin, destination: dest, currency: CUR, trip_class: 1, one_way: "false", period_type: "year", sorting: "price", limit: 30, market: "kr" });
    await sleep(250);
    const rows = (j && Array.isArray(j.data) ? j.data : []).filter(x => x && x.value > 0 && x.depart_date && x.return_date && x.depart_date >= MINDAY && okTrip(x.depart_date, x.return_date));
    if (rows.length) return { dest, trips: rows.map(x => trip(x.depart_date, x.return_date, x.value, x.number_of_changes)), cur: String(j.currency || CUR).toUpperCase() };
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

// 보통 값을 셈할 재료: 출발 달마다 가장 싼 값과, 같은 달에 찾은 값이 8개 이상이면 그 가운데값 [개수, 가운데값]
function monthLows(ts) {
  const all = {}; for (const t of ts) (all[t.da.slice(0, 7)] = all[t.da.slice(0, 7)] || []).push(t.p);
  const lows = [], mm = {};
  for (const k of Object.keys(all).sort()) { const v = all[k].sort((p, q) => p - q); lows.push([k, v[0]]); if (v.length >= 8) mm[k] = [v.length, v[Math.floor(v.length / 2)]]; }
  return { lows, mm };
}
function stats(months) { // 세 달치는 있어야 "보통 값"을 말할 수 있다
  if (months.length < 3) return {};
  const v = months.map(x => x[1]), s = v.slice().sort((a, b) => a - b);
  const lo = months.reduce((a, b) => b[1] < a[1] ? b : a), hi = months.reduce((a, b) => b[1] > a[1] ? b : a);
  const mn = k => `${+k.slice(5, 7)}월`;
  return { avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length), low: s[Math.floor(s.length * 0.25)], high: s[Math.ceil(s.length * 0.75) - 1],
    cheapMonth: mn(lo[0]), cheapPrice: lo[1], peakMonth: mn(hi[0]), peakPrice: hi[1] };
}
function setStats(blk, ts, at) {
  for (const k of [...STAT_KEYS, "seen", "seenAt"]) delete blk[k];
  const { lows, mm } = monthLows(ts), st = stats(lows);
  if (st.avg) Object.assign(blk, st, { statsAt: at });
  if (Object.keys(mm).length) blk.mm = mm; else delete blk.mm;
}
// 달별 최저가가 바뀐 날만 적어 둔다 [날짜, 값] (앱에서 "일주일 전보다 얼마 내렸는지" 보여 줄 때 씀). 긴 일정을 대신 보여 주던 달이 보통 길이로 바뀌면 새로 적기 시작한다
function withHist(list, old, oldAt, nr) {
  const by = Object.fromEntries((old || []).map(m => [m.m, m])), std = m => inR(nights(m.da, m.db), nr);
  return list.map(m => {
    const o = by[m.m] && std(by[m.m]) === std(m) ? by[m.m] : null; let h = o ? (Array.isArray(o.h) ? o.h.slice() : oldAt ? [[oldAt, o.price]] : []) : [];
    const last = h[h.length - 1];
    if (!last || last[1] !== m.price) { if (last && last[0] === TODAY) h.pop(); const q = h[h.length - 1]; if (!q || q[1] !== m.price) h.push([TODAY, m.price]); }
    return { ...m, h: h.slice(-8) };
  });
}
// 찾은 왕복 가운데 보통 휴가 길이(nr)에서 가장 싼 것을 앞에 세운다. 그 길이가 하나도 없을 때만 더 짧거나 긴 일정을 쓴다(앱이 특가로 치지 않음).
// 달별 최저와 보통 값도 같은 길이끼리만 셈한다. 더 길게 가면 더 싼 값이 있으면 lo에 따로 남긴다.
export function fill(blk, trips, nr, { cur, code, at = TODAY }) {
  const all = uniq(trips), ok = all.filter(t => inR(t.n, nr)), use = ok.length ? ok : all, t = lowest(use), low = lowest(all), oldAt = blk.priceAt;
  sameCurrency(blk, cur);
  Object.assign(blk, { price: t.p, currency: cur, da: t.da, db: t.db, dates: `${md(t.da)}~${md(t.db)}`, airline: t.air, stops: stopsTxt(t.st), duration: t.dur, priceAt: at, source: "tp", code });
  if (low.p < t.p && low.n > nr[1]) blk.lo = { price: low.p, da: low.da, db: low.db }; else delete blk.lo;
  blk.months = withHist(monthList(use), blk.months, oldAt, nr);
  setStats(blk, ok, at);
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
// 이 값이 새 특가면 기록할 한 줄, 아니면 null. 같은 날짜 특가를 이미 적었으면 5% 넘게 더 내렸을 때만 다시 적는다(적을 때마다 폰 알림이 가므로)
export function dealOf(id, kind, blk, nr, deals) {
  const usual = usualOf(blk, String(blk.da)), cabin = kind === "biz" ? "biz" : "econ";
  if (!inR(nights(blk.da, blk.db), nr) || !usual || blk.price > usual * (1 - DEAL_PCT / 100)) return null;
  const prev = deals.find(d => d.route === id && d.cabin === cabin && d.da === blk.da && d.db === blk.db);
  if (prev && blk.price > prev.price * 0.95) return null;
  return { key: `${id}-${kind}-${blk.da}-${blk.db}-${blk.price}`, at: TODAY, route: id, cabin, origin: kind === "jeju" ? "jeju" : "seoul", price: blk.price, currency: blk.currency,
    dates: blk.dates, da: blk.da, db: blk.db, airline: blk.airline || "", vsSeason: Math.round((blk.price / usual - 1) * 100) };
}
// 지난 날짜와, 보통 휴가 길이가 아닌 예전 기록은 뺀다
export const keepDeal = d => d && d.da && d.db && d.da >= MINDAY && inR(nights(d.da, d.db), rangeOf(d.route));
const STAT_KEYS = ["avg","low","high","cheapMonth","cheapPrice","peakMonth","peakPrice","lowSeason","highSeason","statsAt"];
function sameCurrency(blk, cur) { // 통화가 바뀌거나 예전 자료(KAYAK)면 비교 값을 버린다
  if (blk.source !== "tp") for (const k of [...STAT_KEYS, "seen", "seenAt", "fixedLimit", "pageUpdated"]) delete blk[k];
  if (blk.currency && blk.currency !== cur)
    for (const k of ["avg","low","high","cheapMonth","cheapPrice","peakMonth","peakPrice","lowSeason","highSeason","seen","fixedLimit","pageUpdated","statsAt","mm","months"]) delete blk[k];
  return blk;
}
export function staleOut(blk) {
  if (blk && blk.price != null && (blk.source !== "tp" || daysAgo(blk.priceAt || "2000-01-01") > STALE_DAYS)) { blk.price = null; blk.dates = ""; blk.da = ""; blk.db = ""; delete blk.lo; }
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
    const nr = r.nr = rangeOf(id);
    // 서울 출발 이코노미
    const e = await cheapest("SEL", codes), econ = r.econ = r.econ || {};
    if (e) {
      const g = await byMonth("SEL", e.dest), s = await allDates("SEL", e.dest);
      fill(econ, [...e.trips, ...g, ...s.map(x => fromRow(x))], nr, { cur: e.cur, code: e.dest });
      if (s.length) (DATES[id] = DATES[id] || {}).s = s;
      updated++;
    } else staleOut(econ);
    // 제주 출발 이코노미
    const jj = codes.includes("CJU") ? null : await cheapest("CJU", codes);
    if (jj) {
      const g = await byMonth("CJU", jj.dest), s = await allDates("CJU", jj.dest);
      fill(r.jeju = r.jeju || {}, [...jj.trips, ...g, ...s.map(x => fromRow(x))], nr, { cur: jj.cur, code: jj.dest });
      if (s.length) (DATES[id] = DATES[id] || {}).j = s;
    } else if (r.jeju) staleOut(r.jeju);
    // 서울 출발 비즈니스
    const b = dom ? null : await business("SEL", codes);
    if (b) {
      const biz = sameCurrency(r.biz = r.biz || {}, b.cur), ok = b.trips.filter(t => inR(t.n, nr)), x = lowest(ok.length ? ok : b.trips);
      Object.assign(biz, { price: x.p, currency: b.cur, da: x.da, db: x.db, dates: `${md(x.da)}~${md(x.db)}`,
        stops: stopsTxt(x.st), airline: biz.source === "tp" ? biz.airline || "" : "", priceAt: TODAY, source: "tp", code: b.dest });
    } else if (r.biz) staleOut(r.biz);
    if (e || jj || b) r.checkedAt = TODAY;
    for (const blk of [r.econ, r.jeju, r.biz]) if (blk) { delete blk.seen; delete blk.seenAt; } // 예전 비교 방식의 기록은 더 쓰지 않는다
    // 기록용 특가: 보통 휴가 길이이고 그 시기 보통 값보다 DEAL_PCT% 이상 싼 일반석
    for (const [kind, blk] of [["econ", r.econ], ["jeju", r.jeju], ["biz", r.biz]]) {
      if (!blk || blk.price == null || blk.priceAt !== TODAY || kind === "jeju") continue;
      const x = dealOf(id, kind, blk, nr, deals);
      if (x) deals.unshift(x);
    }
  }
  if (updated === 0) { console.log(`새 값을 하나도 받지 못해서 저장하지 않았어요 (요청 ${calls}번, 실패 ${fails}번). 다음 차례에 다시 해요.`); process.exit(1); }
  P.routes = routes; P.updatedAt = new Date().toISOString(); P.source = "travelpayouts";
  await writeFile("prices.json", JSON.stringify(P));
  deals = deals.filter(keepDeal);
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
