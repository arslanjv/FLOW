// Drives the real UI in Chromium with a mock phone bridge. Usage: node tools/ui-smoke.js <outdir>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const out = process.argv[2];
const root = path.join(__dirname, '../assets/www');
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); }).listen(0);
const MOCK = `
window.__mock = { level: 18, notifs: true, notified: [], secrets: ['api_token'] };
window.FlowBridge = {
  battery: () => JSON.stringify({ ok: true, level: __mock.level, charging: false }),
  network: () => JSON.stringify({ ok: true, online: true, type: 'wifi' }),
  notificationsEnabled: () => JSON.stringify({ ok: true, enabled: __mock.notifs }),
  notify: (t, m) => { __mock.notified.push([t, m]); return '{"ok":true}'; },
  vibrate: () => '{"ok":true}', toast: () => '{"ok":true}', clipboardGet: () => '{"ok":true,"text":"x"}', clipboardSet: () => '{"ok":true}', openUrl: () => '{"ok":true}',
  info: () => JSON.stringify({ ok: true, sdk: 36, model: 'Test Phone', versionName: '1.0.0' }),
  permissions: () => JSON.stringify({ ok: true, notifications: __mock.notifs, keepAlive: false, sdk: 36 }),
  secretList: () => JSON.stringify({ ok: true, names: __mock.secrets }), secretSet: () => '{"ok":true}', secretDelete: () => '{"ok":true}',
  requestNotifications: () => '{"ok":true}', openNotificationSettings: () => '{"ok":true}', keepAlive: () => '{"ok":true}', setBars: () => {},
  httpStart: (id, r) => setTimeout(() => __flowNative.result(id, JSON.stringify({ ok: true, status: 200, headers: { 'content-type': 'application/json' }, body: '{"name":"Ada"}' })), 30),
  httpCancel: () => {}, saveFile: (id) => setTimeout(() => __flowNative.result(id, '{"ok":true,"saved":true}'), 10), pickFile: (id) => setTimeout(() => __flowNative.result(id, '{"ok":true,"picked":false}'), 10), quit: () => {},
};`;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  await ctx.addInitScript(MOCK); await ctx.addInitScript("try{localStorage.setItem(\"flow.editorTab\",\"canvas\");localStorage.setItem(\"flow.introDone\",\"1\")}catch(e){}");
  const p = await ctx.newPage(); const errs = [];
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  const shot = (n) => p.screenshot({ path: path.join(out, n + '.png') });
  await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForSelector('.welcome');
  await shot('01-home-empty');
  await p.click('text=Browse all'); await p.waitForSelector('.sheet.on'); await p.waitForTimeout(350); await shot('02-new-sheet');
  await p.click('.pal:has-text("Low battery alert")'); await p.waitForSelector('.tplprev'); await p.click('.sheet.on .tplprev .btn.primary'); await p.waitForSelector('.node'); await p.waitForTimeout(500); await shot('03-canvas');
  // open node config
  await p.click('.node:has-text("If / else")', { position: { x: 80, y: 20 } }); await p.waitForSelector('.sheet.on'); await p.waitForTimeout(350); await shot('04-config-if');
  await p.click('.sheet header .iconbtn'); await p.waitForTimeout(300);
  await p.click('[data-tab=outline]'); await p.waitForTimeout(250); await shot('05-outline');
  await p.click('[data-tab=code]'); await p.waitForTimeout(500); await shot('06-code');
  // introduce an error in code
  await p.fill('textarea[aria-label="FlowScript source code"]', 'workflow "x" {\n    when manual\n    log nope\n}\n'); await p.waitForTimeout(500); await shot('07-code-error');
  await p.click('.keys button, .codebar .btn:has-text("Format")').catch(() => {});
  await p.fill('textarea[aria-label="FlowScript source code"]', 'workflow "Low battery alert" {\n    when manual\n    set battery = phone.battery.level\n    if battery < 30 {\n        notify "Battery is " + str(battery)\n    }\n}\n'); await p.waitForTimeout(500);
  await p.click('.codebar .btn.primary'); await p.waitForTimeout(400);
  await p.click('[data-tab=canvas]'); await p.waitForTimeout(400);
  await p.click('button[aria-label="Test run"]'); await p.waitForSelector('.toast.on', { timeout: 8000 }); await p.waitForTimeout(300); await shot('08-after-run');
  const notified = await p.evaluate(() => __mock.notified);
  console.log('notified:', JSON.stringify(notified));
  await p.click('.toast .btn'); await p.waitForTimeout(500); await shot('09-run-detail');
  await p.keyboard.press('Escape');
  await p.evaluate(() => __flowBack()); await p.waitForTimeout(300);
  await p.evaluate(() => __flowBack()); await p.waitForTimeout(400); await shot('10-home');
  await p.click('nav [data-tab=runs]'); await p.waitForTimeout(300); await shot('11-runs');
  await p.click('nav [data-tab=settings]'); await p.waitForTimeout(300); await shot('12-settings');
  console.log('errors:', JSON.stringify(errs));
  await b.close(); srv.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
