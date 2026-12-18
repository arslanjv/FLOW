// Records the real Flow UI (file:// page + mock phone bridge) as crisp 2x video with timed captions.
// A frame is captured by the DevTools screencast, so what you see is exactly what the app drew.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), cp = require('child_process');
const MOCK = fs.readFileSync(path.join(__dirname, 'ui-smoke.js'), 'utf8').match(/const MOCK = `([\s\S]*?)`;/)[1];
const APP = 'file://' + path.join(__dirname, '../assets/www/index.html');

const OVERLAY = `
(() => { const css = document.createElement('style'); css.textContent = '#__tap{position:fixed;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(255,255,255,.28);border:2px solid rgba(255,255,255,.9);box-shadow:0 2px 10px rgba(0,0,0,.45);z-index:99999;pointer-events:none;transition:transform .55s cubic-bezier(.3,.7,.2,1),opacity .3s;opacity:0}#__tap.on{opacity:1}#__tap.down{background:rgba(255,190,70,.55);scale:.82}#__rip{position:fixed;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;border:3px solid rgba(255,190,70,.95);z-index:99998;pointer-events:none;animation:__r .55s ease-out forwards}@keyframes __r{to{transform:scale(4.2);opacity:0}}';
  document.addEventListener('DOMContentLoaded', () => { document.head.appendChild(css); const d = document.createElement('div'); d.id = '__tap'; document.body.appendChild(d); }); })();
`;

class Scene {
  constructor(name, outDir, opts = {}) { this.name = name; this.out = outDir; this.opts = opts; this.frames = []; this.cues = []; this.t0 = null; }
  async start() {
    this.browser = await chromium.launch();
    this.ctx = await this.browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: this.opts.scheme || 'dark' });
    await this.ctx.addInitScript(MOCK + (this.opts.mock || ''));
    await this.ctx.addInitScript(OVERLAY);
    this.p = await this.ctx.newPage(); this.errs = [];
    this.p.on('pageerror', (e) => this.errs.push(e.message));
    this.p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) this.errs.push(m.text()); });
    await this.p.goto(this.opts.url || APP); await this.p.waitForSelector(this.opts.ready || '.empty, .wf'); await this.p.waitForTimeout(400);
    this.cdp = await this.ctx.newCDPSession(this.p);
    this.cdp.on('Page.screencastFrame', async (f) => { this.frames.push({ ts: f.metadata.timestamp, data: f.data }); if (this.t0 === null) this.t0 = f.metadata.timestamp; try { await this.cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (e) { /* closing */ } });
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 780, maxHeight: 1600, everyNthFrame: 1 });
    await this.p.waitForTimeout(500); this.t0 = this.t0 === null ? Date.now() / 1000 : this.t0;
    return this;
  }
  now() { return Math.round((Date.now() / 1000 - this.t0) * 1000) / 1000; }
  /** A caption that shows from now until the next cue. `focus` names a part of the parameter table to highlight. */
  cue(text, focus) { this.cues.push({ t: this.now(), text, focus: focus || null }); return this; }
  wait(ms) { return this.p.waitForTimeout(ms); }
  async moveTo(x, y) { await this.p.evaluate(([x, y]) => { const d = document.getElementById('__tap'); if (!d) return; d.classList.add('on'); d.style.transform = 'translate(' + x + 'px,' + y + 'px)'; }, [x, y]); await this.p.waitForTimeout(600); }
  async tap(sel, o = {}) {
    const el = typeof sel === 'string' ? await this.p.waitForSelector(sel, { timeout: 8000 }) : sel; await el.scrollIntoViewIfNeeded(); await this.p.waitForTimeout(150);
    const b = await el.boundingBox(); const x = b.x + Math.min(b.width / 2, o.dx || b.width / 2), y = b.y + b.height / 2;
    await this.moveTo(x, y);
    await this.p.evaluate(([x, y]) => { const d = document.getElementById('__tap'); d.classList.add('down'); const r = document.createElement('div'); r.id = '__rip'; r.style.left = x + 'px'; r.style.top = y + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 700); }, [x, y]);
    await this.p.waitForTimeout(140); await this.p.touchscreen.tap(x, y);
    await this.p.evaluate(() => document.getElementById('__tap').classList.remove('down'));
    await this.p.waitForTimeout(o.after === undefined ? 700 : o.after);
  }
  async type(sel, text, o = {}) {
    const el = await this.p.waitForSelector(sel, { timeout: 8000 }); await this.tap(el, { after: 200 });
    if (o.clear !== false) await this.p.fill(sel, '');
    for (const ch of text) { await this.p.keyboard.type(ch); await this.p.waitForTimeout(o.delay || 55); }
    await this.p.waitForTimeout(o.after === undefined ? 600 : o.after);
  }
  async swipe(fromY, toY, o = {}) { const x = o.x || 195; await this.moveTo(x, fromY); await this.p.mouse.move(x, fromY); await this.p.evaluate(([a, b]) => { const sc = document.querySelector('.sheet.on .body, .sheet.on, .page, .canvas-wrap, .screen'); if (sc) sc.scrollBy({ top: a - b, behavior: 'smooth' }); }, [fromY, toY]); await this.p.waitForTimeout(o.after || 900); }
  async finish() {
    await this.p.waitForTimeout(900); await this.cdp.send('Page.stopScreencast'); await this.browser.close();
    const dir = path.join(this.out, this.name + '-frames'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const fr = this.frames.filter((f) => f.ts >= this.t0 - 0.6); if (!fr.length) throw new Error('no frames');
    const list = []; const base = fr[0].ts;
    fr.forEach((f, i) => { const n = 'f' + String(i).padStart(5, '0') + '.jpg'; fs.writeFileSync(path.join(dir, n), Buffer.from(f.data, 'base64')); const next = fr[i + 1] ? fr[i + 1].ts : f.ts + 0.5; list.push("file '" + n + "'\nduration " + Math.max(0.02, next - f.ts).toFixed(3)); });
    list.push("file '" + 'f' + String(fr.length - 1).padStart(5, '0') + ".jpg'");
    fs.writeFileSync(path.join(dir, 'list.txt'), list.join('\n'));
    const mp4 = path.join(this.out, this.name + '.mp4');
    cp.execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'), '-vf', 'fps=25,format=yuv420p', '-c:v', 'libx264', '-crf', this.opts.crf || '27', '-preset', 'slow', '-movflags', '+faststart', mp4]);
    const shift = this.t0 - base; // cues are relative to t0; the video starts at the first kept frame
    const cues = this.cues.map((c) => Object.assign({}, c, { t: Math.max(0, Math.round((c.t + shift) * 100) / 100) }));
    fs.writeFileSync(path.join(this.out, this.name + '.json'), JSON.stringify({ cues, errors: this.errs }, null, 1));
    fs.rmSync(dir, { recursive: true, force: true });
    const dur = Number(cp.execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4]).toString());
    return { mp4, bytes: fs.statSync(mp4).size, dur, cues: cues.length, errors: this.errs };
  }
}
module.exports = { Scene, MOCK, APP };
