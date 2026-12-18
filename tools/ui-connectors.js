// Drives the connector UI: templates, palette categories, cron editor, secret chips. Usage: node tools/ui-connectors.js <outdir>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const out = process.argv[2];
const root = path.join(__dirname, '../assets/www');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); }).listen(0);
const MOCK = fs.readFileSync(path.join(__dirname, 'ui-smoke.js'), 'utf8').match(/const MOCK = `([\s\S]*?)`;/)[1];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  for (const [w, scheme] of [[360, 'light'], [412, 'dark']]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme });
    await ctx.addInitScript(MOCK); await ctx.addInitScript("try{localStorage.setItem(\"flow.editorTab\",\"canvas\");localStorage.setItem(\"flow.introDone\",\"1\");localStorage.setItem(\"flow.settings\",JSON.stringify({showAdvanced:true}))}catch(e){}");
    const p = await ctx.newPage(); const errs = [];
    p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
    const shot = (n) => p.screenshot({ path: path.join(out, 'c' + w + '-' + n + '.png') });
    const noOverflow = async (label) => { const bad = await p.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll('.page *, .sheet *, .editor-head *, .tabbar, .tabbar *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > W + 1 || r.left < -1) && !e.closest('.canvas, .vp, .chips, .palchips, .tabbar'); }).map((e) => e.className || e.tagName).slice(0, 4); }); ok(bad.length === 0, w + ' no horizontal overflow: ' + label + ' ' + JSON.stringify(bad)); };
    await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForSelector('.welcome');
    // template: Telegram AI assistant
    await p.click('text=Browse all'); await p.waitForTimeout(350);
    await p.click('.pal:has-text("Telegram AI assistant")'); await p.waitForSelector('.tplprev'); await p.click('.sheet.on .tplprev .btn.primary'); await p.waitForSelector('.node'); await p.waitForTimeout(500);
    ok((await p.$$('.node')).length === 3, w + ' Telegram AI template has 3 steps');
    ok(await p.$('.node:has-text("Telegram message")') !== null, w + ' trigger node shows Telegram message'); await shot('tg-canvas');
    // open the ai node config; secret chips visible
    await p.click('.node:has-text("ask gpt-4o-mini")'); await p.waitForSelector('.sheet.on'); await p.waitForTimeout(400);
    ok(await p.$('.sheet .chip:has-text("api_token")') !== null, w + ' secret chips list stored secrets');
    await shot('ai-config'); await noOverflow('ai config');
    await p.click('.sheet .chip:has-text("api_token")'); await p.waitForTimeout(300);
    const val = await p.$eval('.sheet input[aria-label="API key secret"]', (e) => e.value); ok(val === 'api_token', w + ' tapping a secret chip fills the field');
    await p.click('.sheet header .iconbtn'); await p.waitForTimeout(300);
    // palette categories
    await p.click('text=Add step'); await p.waitForTimeout(350);
    ok(await p.$('.famgrid .fam:has-text("Messaging")') !== null && await p.$('.famgrid .fam:has-text("AI")') !== null, w + ' palette has Messaging and AI groups');
    await p.click('.famgrid .fam:has-text("Messaging")'); await p.waitForTimeout(200);
    const labels = await p.$$eval('.sheet .pal .t', (e) => e.map((x) => x.textContent)); ok(['Send Telegram', 'Send Slack', 'Send Discord', 'Send WhatsApp', 'Send push (ntfy)'].every((l) => labels.includes(l)), w + ' messaging steps listed: ' + labels.join(', '));
    await shot('palette-messaging'); await noOverflow('palette');
    await p.click('.sheet header .iconbtn'); await p.waitForTimeout(300);
    // code view round trip
    await p.click('[data-tab=code]'); await p.waitForTimeout(500);
    const code = await p.$eval('textarea[aria-label="FlowScript source code"]', (e) => e.value).catch(() => '');
    ok(/telegram\.send\(/.test(code) && /ai\.chat\(/.test(code), w + ' code tab shows connector calls'); await shot('code');
    await p.click('[data-tab=canvas]'); await p.waitForTimeout(300);
    await p.click('.editor-head button[aria-label=Back]'); await p.waitForTimeout(500);
    // cron template
    await p.click('.topbar .btn.primary'); await p.waitForTimeout(350);
    await p.click('.pal:has-text("Weekday morning digest")'); await p.waitForSelector('.tplprev'); await p.click('.sheet.on .tplprev .btn.primary'); await p.waitForSelector('.node'); await p.waitForTimeout(500);
    await p.click('.node:has-text("07:30"), .node:has-text("Weekdays")'); await p.waitForSelector('.sheet.on'); await p.waitForTimeout(400);
    const body = await p.$eval('.sheet', (e) => e.textContent); ok(/Weekdays at 07:30/.test(body) && /Next:/.test(body), w + ' cron editor explains the schedule and shows next runs');
    await shot('cron-config'); await noOverflow('cron config');
    await p.fill('.sheet input[aria-label="Cron schedule"]', '61 * * * *'); await p.waitForTimeout(300);
    ok(/out of range/.test(await p.$eval('.sheet', (e) => e.textContent)), w + ' invalid cron shows an error');
    await p.click('.sheet header .iconbtn'); await p.waitForTimeout(300);
    ok(errs.length === 0, w + ' console clean ' + JSON.stringify(errs));
    await ctx.close();
  }
  await b.close(); srv.close();
})();
