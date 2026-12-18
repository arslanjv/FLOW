// Screenshot: "If this step fails" section in a step form. Usage: node tools/ui-retry.js <outdir> [width]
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
  await ctx.addInitScript(MOCK0 + EXTRA); await ctx.addInitScript('try{localStorage.setItem("flow.introDone","1")}catch(e){}');
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const shot = (n) => p.screenshot({ path: path.join(out, n + '.png') });
  const noScroll = async (m) => ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), m + ' has no sideways scroll');
  await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForSelector('nav [data-tab=settings]', { timeout: 6000 }).catch(() => { console.log('BOOT ERRORS', errs.join(' | ')); process.exit(1); });
  await p.setViewportSize({ width: 360, height: 780 });
  const ids = ['counter', 's-pause', 'gmail-digest', 's-lists', 'table-log', 's-xml', 'called-helper'];
  await p.evaluate(async (ids) => {
    const F = window.Flow; let k = 0;
    for (const id of ids) { const t = F.TEMPLATES.find((x) => x.id === id); if (!t) continue; const r = F.compile(t.src); if (!r.ok) continue; F.store.saveWorkflow(r.ir); if (k++ % 2 === 0) { try { F.store.setEnabled(r.ir.workflow.id, true); } catch (e) {} } }
    const first = F.store.index().find((x) => /Count runs/.test(x.name)); if (first) { for (let i = 0; i < 3; i++) { try { await F.engine.run(F.store.getWorkflow(first.id), { trigger: { type: 'manual' } }); } catch (e) {} } }
  }, ids);
  await p.emulateMedia({ colorScheme: 'dark' }); await p.reload(); await p.waitForSelector('nav [data-tab=settings]'); await p.waitForTimeout(700);
  const nav = await p.evaluate(() => Array.from(document.querySelectorAll('nav [data-tab]')).map((e) => e.dataset.tab).join(',')); console.log('tabs', nav);
  const clean = () => p.evaluate(() => document.querySelectorAll('.banner, .notice, .infobox, [class*=banner]').forEach((e) => { if (/Automatic triggers run|not backed up/.test(e.innerText)) e.remove(); }));
  await clean(); await shot('1-workflows');
  await p.locator('.item, .card, [class*=wf]').filter({ hasText: 'Count runs' }).first().click().catch(() => p.click('text=Count runs')); await p.waitForTimeout(900);
  await shot('2-editor');
  await p.locator('text=notify').first().click().catch(() => {}); await p.waitForTimeout(700);
  await shot('3-step');
  await p.reload(); await p.waitForSelector('nav [data-tab=runs]'); await p.waitForTimeout(500);
  await p.click('nav [data-tab=runs]'); await p.waitForTimeout(800);
  await shot('4-runs');
  await p.click('nav [data-tab=settings]'); await p.waitForTimeout(500);
  await shot('5-settings');
  console.log(errs.join(' | ') || 'no console errors');
  await b.close(); srv.close();
})();
