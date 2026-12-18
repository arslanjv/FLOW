const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const out = process.argv[2];
const root = path.join(__dirname, '../assets/www');
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); }).listen(0);
const MOCK = fs.readFileSync(path.join(__dirname, 'ui-smoke.js'), 'utf8').match(/const MOCK = `([\s\S]*?)`;/)[1];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  for (const [w, scheme] of [[360, 'light'], [412, 'dark']]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme });
    await ctx.addInitScript(MOCK); await ctx.addInitScript("try{localStorage.setItem(\"flow.editorTab\",\"canvas\");localStorage.setItem(\"flow.introDone\",\"1\");localStorage.setItem(\"flow.settings\",JSON.stringify({showAdvanced:true}))}catch(e){}");
    const p = await ctx.newPage(); const errs = [];
    p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
    const shot = (n) => p.screenshot({ path: path.join(out, w + '-' + n + '.png') });
    const overflow = async (label) => { const o = await p.evaluate(() => { const bad = []; document.querySelectorAll('.page *, .sheet *, .topbar *, .editor-head *, .tabbar').forEach((e) => { const r = e.getBoundingClientRect(); if (r.width && r.right > innerWidth + 1 && !e.closest('.keys') && !e.closest('.world') && !e.closest('.logbox') && !e.closest('pre') && !e.closest('.tabbar') && !e.closest('.viewport')) bad.push(e.className + ':' + Math.round(r.right)); }); return { sw: document.documentElement.scrollWidth, iw: innerWidth, bad: bad.slice(0, 5) }; }); ok(o.sw <= o.iw && !o.bad.length, w + ' no horizontal overflow on ' + label + (o.bad.length ? ' ' + JSON.stringify(o.bad) : '')); };
    await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForSelector('.welcome');
    await overflow('home-empty'); await shot('home');
    // website template
    await p.click('text=Browse all'); await p.waitForTimeout(350);
    await p.click('.pal:has-text("Website check")'); await p.waitForSelector('.tplprev'); await p.click('.sheet.on .tplprev .btn.primary'); await p.waitForSelector('.node'); await p.waitForTimeout(500);
    await shot('canvas'); await overflow('editor');
    const nodes = await p.$$eval('.node', (e) => e.length); ok(nodes >= 5, w + ' website template rendered ' + nodes + ' nodes');
    // drag a node
    const box = await (await p.$('.node:has-text("Notification")')).boundingBox();
    const before = await p.evaluate(() => JSON.stringify(Object.values(JSON.parse(localStorage.getItem('flow.wf.' + JSON.parse(localStorage.getItem('flow.wfIndex'))[0].id)).ui.layout)));
    await p.mouse.move(box.x + 60, box.y + 20); await p.mouse.down(); await p.mouse.move(box.x + 100, box.y + 70, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(800);
    const after = await p.evaluate(() => JSON.stringify(Object.values(JSON.parse(localStorage.getItem('flow.wf.' + JSON.parse(localStorage.getItem('flow.wfIndex'))[0].id)).ui.layout)));
    ok(before !== after, w + ' dragging a node changes persisted layout');
    // add a step through palette
    await p.click('text=Add step'); await p.waitForTimeout(350); await shot('palette');
    await p.fill('.sheet input[aria-label="Search steps"]', 'wait'); await p.click('.pal:has-text("Wait")'); await p.waitForTimeout(500);
    await p.waitForSelector('.sheet.on'); await shot('config-vibrate');
    await p.fill('.sheet input[inputmode=decimal]', '450'); await p.waitForTimeout(700);
    const vib = await p.evaluate(() => { const ir = JSON.parse(localStorage.getItem('flow.wf.' + JSON.parse(localStorage.getItem('flow.wfIndex'))[0].id)); const n = ir.nodes.find((x) => x.type === 'flow.wait' && x.config.seconds === 450); return n && n.config.seconds; });
    ok(vib === 450, w + ' editing a number field persists a number (' + vib + ')');
    await p.fill('.sheet input[inputmode=decimal]', '-5'); await p.waitForTimeout(500);
    const err = await p.$eval('.sheet .error', (e) => e.textContent).catch(() => ''); ok(/at least|at most/.test(err), w + ' inline validation shows range error: ' + err);
    await p.fill('.sheet input[inputmode=decimal]', '200'); await p.click('.sheet header .iconbtn'); await p.waitForTimeout(300);
    // real touch tap on a node must open the sheet and keep it open (ghost click regression)
    { await p.waitForTimeout(400); const nb = await (await p.$('.node:has-text("Notification")')).boundingBox();
      await p.touchscreen.tap(nb.x + nb.width / 2, nb.y + nb.height / 2); await p.waitForTimeout(1000);
      ok(await p.$('.sheet.on') !== null, w + ' touch tap on a node keeps its sheet open');
      await p.click('.sheet header .iconbtn'); await p.waitForTimeout(400); }
    // undo
    await p.click('button[aria-label=Undo]'); await p.waitForTimeout(300);
    // run (website will go through mock http 200 JSON -> no notify)
    await p.click('button[aria-label="Test run"]'); await p.waitForSelector('.toast.on', { timeout: 8000 }); await p.waitForTimeout(200); await shot('run-toast');
    // problems: break it
    await p.click('[data-tab=outline]'); await p.waitForTimeout(300); await shot('outline');
    await overflow('outline');
    await p.evaluate(() => __flowBack()); await p.waitForTimeout(400);
    // enable interval workflow -> keep-running choice
    await p.click('.switch'); await p.waitForSelector('.dialog.on', { timeout: 3000 }); await p.click('.dialog .btn:has-text("Switch on")').catch(() => {}); await p.waitForTimeout(600); await p.waitForSelector('.dialog.on', { timeout: 3000 }); await shot('keepalive-dialog');
    await p.click('.dialog .btn:has-text("Only while Flow is open")'); await p.waitForTimeout(300);
    const st = await p.$eval('.pill.ok, .pill.warn', (e) => e.textContent); ok(/Armed/.test(st), w + ' enabled interval workflow shows Armed: ' + st);
    // import flowscript with secret
    await p.click('button[aria-label=Import]'); await p.waitForTimeout(350);
    await p.fill('.sheet textarea', 'workflow "Imported" {\n  when manual\n  set r = http.get("https://api.test.dev/x", headers: { A: "Bearer " + secret("tok2") })\n  fail "intentional " + str(r.status)\n}');
    await p.click('.sheet .btn.primary'); await p.waitForSelector('.dialog.on'); await shot('import-review');
    const txt = await p.$eval('.dialog', (e) => e.textContent); ok(/api\.test\.dev/.test(txt) && /tok2/.test(txt) && /switched off/.test(txt), w + ' import review lists host and secret name');
    await p.click('.dialog .btn.primary'); await p.waitForTimeout(500);
    ok(await p.$$eval('.wf', (e) => e.length) === 2, w + ' imported workflow added (disabled)');
    // run imported -> failure surfaced
    await p.click('.wf:has-text("Imported") button[aria-label="Run now"]'); await p.waitForSelector('.toast.on'); await p.click('.toast .btn'); await p.waitForTimeout(600); await shot('run-failed');
    const rt = await p.$eval('.screen .banner.err', (e) => e.textContent); ok(/intentional 200/.test(rt), w + ' failed run shows error: ' + rt.slice(0, 40));
    await overflow('run-detail');
    await p.evaluate(() => __flowBack()); await p.waitForTimeout(300);
    await p.click('nav [data-tab=settings]'); await p.waitForTimeout(300); await overflow('settings'); await shot('settings');
    ok(errs.length === 0, w + ' console clean ' + JSON.stringify(errs));
    await ctx.close();
  }
  await b.close(); srv.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
