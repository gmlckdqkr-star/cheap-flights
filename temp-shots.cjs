const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const out = async (n, buf) => { const s = buf.toString('base64'); console.log('@@BEGIN ' + n); for (let i = 0; i < s.length; i += 8000) console.log('@@' + s.slice(i, i + 8000)); console.log('@@END ' + n); };
  const shot = async (n, { w = 360, h = 740, dark = false, set = {}, act, clip } = {}) => {
    const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: dark ? 'dark' : 'light', locale: 'ko-KR', timezoneId: 'Asia/Seoul', serviceWorkers: 'block' });
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('response', r => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url()); });
    await p.addInitScript(s => localStorage.setItem('fa-settings', JSON.stringify(s)), set);
    await p.addInitScript(() => { window.__cls = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
    await p.goto('http://127.0.0.1:8765/index.html'); await p.waitForTimeout(2500);
    if (act) await act(p); await p.waitForTimeout(500);
    const m = await p.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e || !e.offsetParent) return null; const x = e.getBoundingClientRect(); return [x.left, x.top, x.right, x.bottom].map(v => Math.round(v)); }; return { mio: r('.mio'), pass: r('.pass'), lede: r('#lede'), seg: r('.seg'), top: r('.top'), head: document.querySelector('#head').textContent, w: document.documentElement.scrollWidth, cls: +window.__cls.toFixed(4), empty: r('.empty') }; });
    console.log('INFO', n, JSON.stringify(m), JSON.stringify(errs));
    await out(n, await p.screenshot({ type: 'jpeg', quality: 72, clip })); await c.close();
  };
  const empty = async p => { await p.evaluate(() => [...document.querySelectorAll('.chip')].find(x => x.dataset.r === '찜한 곳').click()); };
  await shot('home-360-light');
  await shot('home-360-dark', { dark: true });
  await shot('nodeal-412-light', { w: 412, h: 800, set: { pct: 50 } });
  await shot('dom-360-light', { set: { scope: 'domestic' } });
  await shot('empty-360-light', { act: empty });
  await shot('empty-360-dark', { dark: true, act: empty });
  await shot('home-320-light', { w: 320, h: 640 });
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
