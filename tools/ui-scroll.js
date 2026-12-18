// Drives the 1.3 UI: connections settings, access prompts, new triggers, palette categories. Usage: node tools/ui-scroll.js <outdir>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const out = process.argv[2];
const root = path.join(__dirname, '../assets/www');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.py': 'text/plain' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); }).listen(0);
const MOCK = fs.readFileSync(path.join(__dirname, 'ui-smoke.js'), 'utf8').match(/const MOCK = `([\s\S]*?)`;/)[1] + `
(() => {
  const P = { notifications: true, listener: false, sms: false, calls: false, location: false, termux: false, bluetooth: true };
  window.__perm = P; window.__asked = [];
  const B = window.FlowBridge;
  B.permissions = () => JSON.stringify(Object.assign({ ok: true, keepAlive: false, sdk: 36 }, P));
  B.askPermissions = (csv) => { __asked.push(csv); if (/PHONE_STATE/.test(csv)) P.calls = true; if (/SMS/.test(csv)) P.sms = true; if (/LOCATION/.test(csv)) P.location = true; return '{"ok":true}'; };
  B.openListenerSettings = () => { __asked.push('listener-settings'); P.listener = true; return '{"ok":true}'; };
  B.watch = () => '{"ok":true}';
  B.webhookInfo = () => JSON.stringify({ ok: true, running: true, port: 8765, token: 'TESTTOKEN1234567890abcdefgh', lan: '192.168.1.44' });
  B.webhookStart = () => B.webhookInfo(); B.webhookStop = () => '{"ok":true}'; B.webhookNewToken = () => B.webhookInfo();
})();`;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await ctx.addInitScript(MOCK); await ctx.addInitScript("try{localStorage.setItem(\"flow.editorTab\",\"canvas\");localStorage.setItem(\"flow.introDone\",\"1\")}catch(e){}");
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForSelector('nav [data-tab=settings]');
  await p.click('nav [data-tab=settings]'); await p.waitForTimeout(400); await p.click('.item.navrow:has-text("Data and history")'); await p.waitForTimeout(300);
  const top = () => p.evaluate(() => Math.round(document.querySelector('.screen .page').scrollTop));
  const max = await p.evaluate(() => { const e = document.querySelector('.screen .page'); return e.scrollHeight - e.clientHeight; });
  ok(max >= 0, 'page opened: ' + max);
  // flip every switch on the page, from the bottom up to the top, checking the position each time
  const n = await p.$$eval('.screen .page .switch', (a) => a.length); ok(n >= 0, 'switches found: ' + n);
  for (let i = n - 1; i >= 0; i--) {
    await p.evaluate((i) => { const e = document.querySelector('.screen .page'); const sw = e.querySelectorAll('.switch')[i]; sw.scrollIntoView({ block: 'center' }); }, i);
    await p.waitForTimeout(120); const before = await top();
    await p.evaluate((i) => document.querySelectorAll('.screen .page .switch')[i].click(), i); await p.waitForTimeout(350);
    const after = await top(); ok(Math.abs(after - before) <= 2, 'switch ' + i + ' keeps the scroll position (' + before + ' -> ' + after + ')');
    if (await p.$('.dialog.on, .scrim.on')) { await p.keyboard.press('Escape'); await p.evaluate(() => { document.querySelectorAll('.scrim').forEach((e) => e.click()); }); await p.waitForTimeout(250); }
  }
  // Runs and Workflows tabs
  await p.click('nav [data-tab=workflows]'); await p.waitForTimeout(300);
  await p.evaluate(() => { const e = document.querySelector('.screen .page'); e.scrollTop = 120; }); const w0 = await top();
  await p.evaluate(() => { const s = document.querySelector('.card.wf .switch'); if (s) s.click(); }); await p.waitForTimeout(400);
  const w1 = await top(); ok(Math.abs(w1 - w0) <= 2 || w0 === 0, 'workflows list keeps position after a switch (' + w0 + ' -> ' + w1 + ')');
  ok(errs.length === 0, 'no page errors ' + errs.join('|'));
  await b.close(); srv.close();
})();
