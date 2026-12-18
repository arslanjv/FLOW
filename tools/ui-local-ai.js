// Real end-to-end test of local models from a file:// page (same origin type as the app on Android).
// Usage: node tools/ui-local-ai.js <outdir>
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const out = process.argv[2] || '/tmp';
const MOCK = fs.readFileSync(path.join(__dirname, 'ui-smoke.js'), 'utf8').match(/const MOCK = `([\s\S]*?)`;/)[1];
const fx = (n) => path.join(__dirname, '../tests/fixtures', n);
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  await ctx.addInitScript(MOCK); await ctx.addInitScript("try{localStorage.setItem(\"flow.editorTab\",\"canvas\");localStorage.setItem(\"flow.introDone\",\"1\")}catch(e){}");
  const p = await ctx.newPage(); const errs = [];
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  const shot = (n) => p.screenshot({ path: path.join(out, 'ai-' + n + '.png') });
  await p.goto('file://' + path.join(__dirname, '../assets/www/index.html')); await p.waitForSelector('.welcome');
  await p.click('nav [data-tab=settings]'); await p.waitForTimeout(300);
  const txt = () => p.$eval('.sheet.on, .sheet', (e) => e.textContent).catch(() => '');
  async function importFile(name) {
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('button.item:has-text("Import a model file")')]);
    await fc.setFiles(fx(name)); await p.waitForSelector('.sheet.on'); await p.waitForTimeout(600);
  }
  // refused kinds
  await importFile('flux.gguf'); let t = await txt(); ok(/Image generation model/.test(t) && /Cannot use this file/.test(t), 'image-generation file is recognised and refused'); await shot('refused'); await p.click('.sheet.on header .iconbtn'); await p.waitForTimeout(300);
  await importFile('bert.gguf'); t = await txt(); ok(/Embedding model/.test(t), 'embedding file is recognised'); await p.click('.sheet.on header .iconbtn'); await p.waitForTimeout(300);
  await importFile('notgguf.bin'); t = await txt(); ok(/Not a GGUF file/.test(t), 'non-GGUF file is explained'); await p.click('.sheet.on header .iconbtn'); await p.waitForTimeout(300);
  // real import
  await importFile('tiny-chat.gguf'); t = await txt(); ok(/Chat model/.test(t) && /Import model/.test(t), 'chat model detected as Chat model'); await shot('import');
  await p.click('.sheet.on .btn.primary:has-text("Import")'); await p.waitForTimeout(900);
  ok(await p.$('.item:has-text("tiny-test")') !== null, 'imported model is listed'); await shot('list');
  // survives reload
  await p.reload(); await p.waitForSelector('.welcome'); await p.click('nav [data-tab=settings]'); await p.waitForTimeout(300);
  ok(await p.$('.item:has-text("tiny-test")') !== null, 'model is still there after restarting the page');
  // run it for real from the Try sheet
  await p.click('button[aria-label="Try tiny-test"]'); await p.waitForSelector('.sheet.on'); await p.click('.sheet.on .btn.primary:has-text("Run")');
  await p.waitForFunction(() => /tokens in/.test(document.querySelector('.sheet.on').textContent) || /could not|failed/i.test(document.querySelector('.sheet.on').textContent), null, { timeout: 90000 });
  t = await txt(); ok(/tokens in [\d.]+ s/.test(t), 'Try sheet ran the model: ' + t.slice(-40).replace(/\n/g, ' ')); await shot('try');
  await p.click('.sheet.on header .iconbtn'); await p.waitForTimeout(300);
  // real node run through the connector
  const r = await p.evaluate(async () => { const F = window.Flow; return F.CONNECTORS['ai.local'].run({ model: 'tiny-test', system: 'Be short', prompt: 'hello world', maxTokens: 6, temperature: 0 }, { localAI: F.localAI }); });
  ok(r && typeof r.text === 'string' && r.tokens > 0 && r.seconds >= 0 && r.model === 'tiny-test', 'ai.local node returns text/tokens/seconds: ' + JSON.stringify(r));
  const bad = await p.evaluate(async () => { try { await Flow.localAI.run({ model: 'nope', prompt: 'x' }); } catch (e) { return e.message; } });
  ok(/No local model named "nope"/.test(bad), 'unknown model gives a helpful error');
  const nov = await p.evaluate(async () => { try { await Flow.localAI.run({ model: 'tiny-test', prompt: 'x', image: 'AAAA' }); } catch (e) { return e.message; } });
  ok(/no adapter linked/.test(nov), 'picture without adapter is refused clearly');
  // delete
  await p.click('button[aria-label="Delete tiny-test"]'); await p.waitForTimeout(300); await p.click('.dialog .btn.danger, .dialog button:has-text("Delete")').catch(() => {}); await p.waitForTimeout(500);
  ok(await p.$('.item:has-text("tiny-test")') === null, 'model can be deleted');
  const real = errs.filter((e) => !/favicon|net::ERR/.test(e)); ok(real.length === 0, 'no console errors' + (real.length ? ': ' + real.join(' | ').slice(0, 300) : ''));
  await b.close();
})();
