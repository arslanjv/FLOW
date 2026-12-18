// Drives the 1.3 UI: connections settings, access prompts, new triggers, palette categories. Usage: node tools/ui-triggers.js <outdir>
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
  for (const [w, scheme] of [[360, 'light'], [412, 'dark']]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme });
    await ctx.addInitScript(MOCK); await ctx.addInitScript("try{localStorage.setItem(\"flow.editorTab\",\"canvas\");localStorage.setItem(\"flow.introDone\",\"1\");localStorage.setItem(\"flow.settings\",JSON.stringify({showAdvanced:true}))}catch(e){}");
    const p = await ctx.newPage(); const errs = [];
    p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
    const shot = (n) => p.screenshot({ path: path.join(out, 't' + w + '-' + n + '.png') });
    const overflow = async (label) => { const bad = await p.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll('.page *, .sheet *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > W + 1 || r.left < -1) && getComputedStyle(e).position !== 'fixed' && !e.closest('.chips, .codebar, .tabs, .logbox, pre, .mono'); }).slice(0, 3).map((e) => e.className + ':' + Math.round(e.getBoundingClientRect().right)); }); ok(bad.length === 0, w + ' no overflow on ' + label + (bad.length ? ' ' + bad.join(' ') : '')); };
    await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForSelector('.welcome');
    // template list shows the new templates
    await p.click('text=Browse all'); await p.waitForSelector('.sheet.on'); await p.waitForTimeout(350);
    for (const t of ['Interview email → Telegram', 'Forward urgent WhatsApp to Telegram', 'Missed call → Telegram']) ok(await p.$('.pal:has-text("' + t + '")') !== null, w + ' template: ' + t);
    await p.click('.pal:has-text("Interview email")'); await p.waitForSelector('.tplprev'); await p.click('.sheet.on .tplprev .btn.primary'); await p.waitForSelector('.node'); await p.waitForTimeout(600); await shot('interview-canvas');
    ok(await p.$('.node:has-text("Email")') !== null, w + ' trigger node is the email trigger');
    await p.click('.node:has-text("interview")', { position: { x: 80, y: 20 } }); await p.waitForSelector('.sheet.on'); await p.waitForTimeout(400); await shot('email-config'); await overflow('email trigger config');
    for (const l of ['Mail server', 'Email address', 'App password secret', 'Subject contains', 'Check every (s)']) ok(await p.$('.sheet [aria-label="' + l + '"], .sheet :text("' + l + '")') !== null, w + ' field: ' + l);
    await p.click('.sheet header .iconbtn'); await p.waitForTimeout(300);
    // code view shows the FlowScript trigger
    await p.click('[data-tab=code]'); await p.waitForTimeout(500);
    const code = await p.$eval('textarea[aria-label="FlowScript source code"]', (e) => e.value); ok(/when email\.received\(/.test(code) && /find\(trigger\.text/.test(code), w + ' code view shows when email.received and regex find');
    await p.evaluate(() => __flowBack()); await p.waitForTimeout(400);
    // Missed call: enabling asks for the Phone permission inside the app
    await p.click('.topbar .btn.primary'); await p.waitForSelector('.sheet.on'); await p.waitForTimeout(350);
    await p.click('.pal:has-text("Missed call")'); await p.waitForSelector('.tplprev'); await p.click('.sheet.on .tplprev .btn.primary'); await p.waitForSelector('.node'); await p.waitForTimeout(500);
    await p.evaluate(() => __flowBack()); await p.waitForTimeout(400);
    await p.click('.card.wf:has-text("Missed call alert") .switch'); await p.waitForSelector('.dialog, .modal, [role=dialog]'); await p.waitForTimeout(300); await shot('call-permission-ask');
    await p.click('.dialog .btn:has-text("Switch on")'); await p.waitForTimeout(500);
    const txt = await p.innerText('body'); ok(/Phone calls\?/.test(txt), w + ' enabling a call trigger asks for the phone permission in the app');
    await p.click('button:has-text("Continue")'); await p.waitForTimeout(900);
    ok((await p.evaluate(() => __asked)).some((s) => /READ_PHONE_STATE/.test(s)), w + ' Android permission was requested');
    await p.click('button:has-text("Only while Flow is open")').catch(() => {}); await p.waitForTimeout(400);
    await shot('after-allow');
    const pill = await p.innerText('.card.wf:has-text("Missed call alert")'); ok(/Armed/.test(pill), w + ' trigger is armed after allowing: ' + pill.replace(/\n/g, ' '));
    // Settings → Connections
    await p.click('nav [data-tab=settings]'); await p.waitForTimeout(500);
    await shot('settings-home');
    const home = await p.innerText('body'); ok(/Background and battery/.test(home) && /Permissions and access/.test(home) && /Connections/.test(home) && /Secrets/.test(home), w + ' Settings home lists its places');
    const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); ok(!over, w + ' settings home has no sideways scroll');
    await p.click('.item.navrow:has-text("Connections")'); await p.waitForTimeout(300); await shot('settings-connections');
    const body = await p.innerText('body');
    ok(/TESTTOKEN1234567890abcdefgh/.test(body), w + ' token is shown on the Connections page');
    await p.click('.topbar .iconbtn[aria-label=Back]'); await p.waitForTimeout(250);
    await p.click('.item.navrow:has-text("Permissions and access")'); await p.waitForTimeout(300); await shot('settings-access');
    const acc = await p.innerText('body'); ok(/Notification access/.test(acc) && /Run in Termux/.test(acc) && /Location/.test(acc) && /Screen control/.test(acc), w + ' access rows listed');
    await p.click('.topbar .iconbtn[aria-label=Back]'); await p.waitForTimeout(250);
    await p.click('.item.navrow:has-text("Computer, server")'); await p.waitForTimeout(300);
    const body2 = await p.innerText('body'); ok(/Flow Agent/.test(body2) && /Save file/.test(body2), w + ' agent download offered');
    await p.click('.topbar .iconbtn[aria-label=Back]'); await p.waitForTimeout(250);
    await overflow('settings connections');
    // palette categories and search
    await p.click('nav [data-tab=workflows]'); await p.waitForTimeout(300);
    await p.click('.card.wf >> nth=0'); await p.waitForSelector('.node'); await p.waitForTimeout(400);
    await p.click('.oadd, button:has-text("Add step")'); await p.waitForSelector('.sheet.on'); await p.waitForTimeout(400);
    const fams = await p.$$eval('.sheet .famgrid .fam', (a) => a.map((x) => x.textContent)); ok(['Logic and flow', 'Phone and device', 'Files and data', 'Computer'].every((c) => fams.some((t) => t.includes(c))), w + ' palette families: ' + fams.length);
    await shot('palette-home');
    await p.fill('.sheet .search input', 'termux'); await p.waitForTimeout(250); await shot('palette-search');
    const labels = await p.$$eval('.sheet .pal .t', (a) => a.map((x) => x.textContent)); ok(labels.includes('Run in Termux'), w + ' search finds Termux: ' + labels.join('|'));
    await p.fill('.sheet .search input', 'mcp'); await p.waitForTimeout(250);
    ok((await p.$$eval('.sheet .pal .t', (a) => a.map((x) => x.textContent))).includes('Call MCP tool'), w + ' search finds MCP');
    await overflow('palette');
    ok(errs.length === 0, w + ' no console errors ' + errs.join(' | '));
    await ctx.close();
  }
  await b.close(); srv.close();
})();
