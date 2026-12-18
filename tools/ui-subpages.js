// Screenshots every Settings sub page. Usage: node tools/ui-subpages.js <outdir> [width]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const out = process.argv[2]; const W = +(process.argv[3] || 360); fs.mkdirSync(out, { recursive: true });
const root = path.join(__dirname, '../assets/www');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.py': 'text/plain' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); }).listen(0);
const src = fs.readFileSync(path.join(__dirname, 'ui-scroll.js'), 'utf8');
const MOCK0 = fs.readFileSync(path.join(__dirname, 'ui-smoke.js'), 'utf8').match(/const MOCK = `([\s\S]*?)`;/)[1] + src.match(/const MOCK = [\s\S]*?\+ `([\s\S]*?)`;/)[1];
const TELE = `(() => { let n = 0, cpu = 1000, rx = 5000; const B = window.FlowBridge;
  B.telemetry = () => { n++; cpu += 80 + (n % 7) * 40; rx += 3000 * (n % 5); return JSON.stringify({ ok: true, t: Date.now(), cpuMs: cpu, appPssKb: 180000 + n * 300, heapUsedKb: 30000 + n * 50, threads: 41, ramFreeKb: 2100000, ramTotalKb: 5800000, battery: 63.5, charging: false, tempC: 31.2, currentMa: 312.4, netRx: rx, netTx: rx / 3, devRx: rx, devTx: rx, screenOn: true, kaWakeMs: 0 }); };
  B.autostartInfo = () => '{"ok":true,"brand":"Xiaomi","hasAutostart":true}'; B.autostartOpen = (k) => { (window.__auto = window.__auto || []).push(k); return '{"ok":true,"fallback":false}'; };
})();`;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: W, height: 740 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await ctx.addInitScript(MOCK0 + TELE); await ctx.addInitScript("try{localStorage.setItem(\"flow.editorTab\",\"canvas\");localStorage.setItem(\"flow.introDone\",\"1\")}catch(e){}");
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForSelector('nav [data-tab=settings]');
  await p.click('nav [data-tab=settings]'); await p.waitForTimeout(400);
  await p.screenshot({ path: out + '/home.png' });
  const names = await p.$$eval('.item.navrow .t', (a) => a.map((e) => e.textContent));
  for (const n of names) {
    await p.click('.item.navrow:has-text("' + n.replace(/"/g, '') + '")'); await p.waitForTimeout(500);
    const slug = n.toLowerCase().replace(/[^a-z]+/g, '-');
    await p.screenshot({ path: out + '/' + slug + '.png', fullPage: false });
    const over = await p.evaluate(() => { const e = document.querySelector('.screen .page'); return e.scrollWidth - e.clientWidth; });
    ok(over <= 1, n + ' no horizontal overflow (' + over + ')');
    await p.click('.topbar .iconbtn[aria-label=Back]'); await p.waitForTimeout(250);
  }
  // live telemetry with the switch on
  await p.click('.item.navrow:has-text("Live telemetry")'); await p.waitForTimeout(300);
  await p.click('.screen .page .switch >> nth=0'); await p.waitForTimeout(4500);
  await p.screenshot({ path: out + '/telemetry-live.png' });
  await p.evaluate(() => { const e = document.querySelector('.screen .page'); e.scrollTop = 600; }); await p.waitForTimeout(300);
  await p.screenshot({ path: out + '/telemetry-live2.png' });
  const nG = await p.$$eval('.tg', (a) => a.length), nS = await p.$$eval('.ts path[fill=none]', (a) => a.filter((x) => x.getAttribute('d')).length);
  ok(nG === 4 && nS >= 3, 'live gauges ' + nG + ', sparklines drawn ' + nS);
  await p.click('.topbar .iconbtn[aria-label=Back]'); await p.waitForTimeout(1500);
  const lens = await p.evaluate(() => window.Flow.telemetry.listeners.size + ':' + !!window.Flow.telemetry.timer);
  ok(lens === '0:false', 'sampler stops when the page is left (' + lens + ')');
  ok(errs.length === 0, 'no page errors ' + errs.join('|'));
  await b.close(); srv.close();
})();
