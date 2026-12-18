// Screenshots: first-run intro and guided tour. Usage: node tools/ui-files.js <outdir> [width]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const out = process.argv[2]; const W = +(process.argv[3] || 360); fs.mkdirSync(out, { recursive: true });
const root = path.join(__dirname, '../assets/www');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(0);
const src = fs.readFileSync(path.join(__dirname, 'ui-scroll.js'), 'utf8');
const MOCK0 = fs.readFileSync(path.join(__dirname, 'ui-smoke.js'), 'utf8').match(/const MOCK = `([\s\S]*?)`;/)[1] + src.match(/const MOCK = [\s\S]*?\+ `([\s\S]*?)`;/)[1];
const EXTRA = `(() => { const B = window.FlowBridge; const prev = B.deviceStart;
  B.deviceStart = (id, req) => { const r = JSON.parse(req); let a = { ok: true };
    if (r.action === 'shizuku.status') a = { ok: true, state: 'ready', who: 'shell (adb)', version: 13 };
    else if (r.action === 'app.list') a = { ok: true, items: [{ name: 'Facebook', package: 'com.facebook.katana' }, { name: 'WhatsApp', package: 'com.whatsapp' }, { name: 'Chrome', package: 'com.android.chrome' }, { name: 'Camera', package: 'com.android.camera' }] };
    else if (r.action === 'shizuku.setup') a = { ok: true, results: (r.items || []).map((i, k) => ({ id: i, ok: k !== 3, note: k === 3 ? 'Security exception' : '' })) };
    setTimeout(() => window.__flowNative.result(id, JSON.stringify(a)), 5); };
  B.pickDocument = (id, kind) => setTimeout(() => window.__flowNative.result(id, JSON.stringify({ ok: true, picked: true, uri: 'content://tree/Reports', name: 'Reports' })), 5);
})();`;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: W, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await ctx.addInitScript(MOCK0 + EXTRA);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const shot = (n) => p.screenshot({ path: path.join(out, n + '.png') });
  await p.goto('http://localhost:' + srv.address().port + '/');
  await p.waitForSelector('.intro', { timeout: 8000 }).catch(() => {}); ok(await p.$('.intro') !== null, 'intro slides appear on first launch');
  await shot('intro1'); await p.click('.intro .btn.primary'); await p.click('.intro .btn.primary'); await shot('intro3'); await p.click('.intro .btn.primary');
  await shot('intro4'); ok((await p.innerText('.intro')).includes('tour'), 'last slide offers the tour');
  await p.click('.intro .btn.primary'); await p.waitForSelector('.tcard');
  let n = 0, taps = 0; const seen = [];
  while (await p.$('.tour') && n++ < 40) {
    await p.waitForTimeout(450);
    const title = await p.innerText('.tcard h3').catch(() => ''); if (!title) continue; if (seen[seen.length - 1] === title) { await p.waitForTimeout(400); }
    seen.push(title); await shot('tour-' + String(n).padStart(2, '0'));
    const tap = await p.$('.tcard .thint');
    if (tap) { taps++; const r = await (await p.$('.tring')).boundingBox(); await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); }
    else { await p.click('.tcard .btn.primary'); }
    await p.waitForTimeout(250);
  }
  console.log(seen.join(' > '));
  ok(await p.$('.tour') === null, 'tour finished and closed'); ok(taps >= 6, 'tour asked for ' + taps + ' real taps');
  ok(await p.evaluate(() => localStorage.getItem('flow.tourDone') === '1' && localStorage.getItem('flow.introDone') === '1'), 'flags saved');
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('flow.wfIndex') || '[]').length) === 1, 'the tour created one example workflow');
  await p.reload(); await p.waitForTimeout(1200); ok(await p.$('.intro') === null && await p.$('.tour') === null, 'nothing shows again after a reload');
  console.log(errs.length ? 'ERRORS ' + errs.join(' | ') : 'no console errors'); ok(!errs.length, 'no console errors');
  await b.close(); srv.close();
})();
