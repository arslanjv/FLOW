// Permission handling: the app must follow the real Android state and never keep showing "Allow" after it was granted.
// Usage: node tools/ui-permissions.js <outdir>
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const out = process.argv[2] || '/tmp';
const MOCK = fs.readFileSync(path.join(__dirname, 'ui-smoke.js'), 'utf8').match(/const MOCK = `([\s\S]*?)`;/)[1];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const PERM = `
Object.assign(window.__mock, { perm: { notifications: false, notifPromptable: false, notifAppEnabled: false, notifChannelBlocked: false, batteryUnrestricted: false, wakeLock: false, keepAlive: false }, opened: 0 });
FlowBridge.permissions = () => JSON.stringify(Object.assign({ ok: true, sdk: 34 }, __mock.perm));
FlowBridge.notificationsEnabled = () => JSON.stringify({ ok: true, enabled: __mock.perm.notifications });
// the person goes to Android settings, switches the permission on, comes back: Java then calls __flowResume
FlowBridge.openNotificationSettings = () => { __mock.opened++; setTimeout(() => { __mock.perm.notifications = true; __mock.perm.notifAppEnabled = true; window.__flowResume && window.__flowResume(); }, 400); return '{"ok":true}'; };
`;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  await ctx.addInitScript(MOCK + PERM); await ctx.addInitScript("try{localStorage.setItem(\"flow.editorTab\",\"canvas\");localStorage.setItem(\"flow.introDone\",\"1\")}catch(e){}");
  const p = await ctx.newPage(); const errs = [];
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto('file://' + path.join(__dirname, '../assets/www/index.html')); await p.waitForSelector('.welcome');
  await p.click('nav [data-tab=settings]'); await p.waitForTimeout(300); await p.click('.item.navrow:has-text("Background and battery")'); await p.waitForTimeout(300);
  const row = () => p.$eval('.item:has-text("Notifications")', (e) => e.textContent).catch(() => '');
  ok(/Allow/.test(await row()) && !/Allowed/.test(await row()), 'shows Allow while notifications are off');
  // 1. granted in Android settings by hand, then the app regains focus -> must flip without any tap
  await p.evaluate(() => { __mock.perm.notifications = true; __mock.perm.notifAppEnabled = true; });
  await p.evaluate(() => window.dispatchEvent(new Event('focus'))); await p.waitForTimeout(300);
  ok(/Allowed/.test(await row()), 'focus event refreshes the row to Allowed');
  await p.evaluate(() => { __mock.perm.notifications = false; __mock.perm.notifAppEnabled = false; window.__flowResume(); }); await p.waitForTimeout(300);
  ok(!/Allowed/.test(await row()), 'switching it off in Android is also picked up');
  // 2. tap Allow: Flow opens the right Android page by itself, waits, and updates when the person returns
  await p.click('.item:has-text("Notifications") .btn:has-text("Allow")'); await p.waitForTimeout(2200);
  ok(await p.evaluate(() => __mock.opened) === 1, 'Allow opened the Android notification page itself (not a dead button)');
  ok(/Allowed/.test(await row()), 'after coming back the row shows Allowed without another tap');
  await p.screenshot({ path: path.join(out, 'perm-allowed.png') });
  // 3. a blocked channel is explained, not shown as a mystery
  await p.evaluate(() => { __mock.perm.notifChannelBlocked = true; __mock.perm.notifications = false; window.__flowResume(); }); await p.waitForTimeout(300);
  ok(/channel is switched off/.test(await row()), 'blocked notification channel is explained');
  // 4. running a notify workflow while off asks in-app, then continues by itself
  await p.evaluate(() => { __mock.perm = Object.assign(__mock.perm, { notifChannelBlocked: false, notifications: false, notifAppEnabled: false }); __mock.opened = 0; });
  await p.click('nav [data-tab=workflows]'); await p.waitForTimeout(300);
  await p.click('text=Browse all'); await p.waitForTimeout(350);
  await p.click('.pal:has-text("Low battery alert")').catch(async () => { await p.click('.pal >> nth=0'); }); await p.waitForSelector('.tplprev'); await p.click('.sheet.on .tplprev .btn.primary'); await p.waitForSelector('.node'); await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(out, 'perm-editor.png') });
  await p.click('button[aria-label="Test run"]'); await p.waitForSelector('.dialog, .modal, [role=dialog]', { timeout: 4000 }).catch(() => {});
  ok(await p.$('button:has-text("Allow notifications")') !== null, 'running a notifying workflow with notifications off asks in the app');
  await p.screenshot({ path: path.join(out, 'perm-ask.png') });
  await p.click('button:has-text("Allow notifications")'); await p.waitForTimeout(3500);
  ok(await p.evaluate(() => __mock.opened) === 1 && await p.evaluate(() => __mock.perm.notifications) === true, 'Continue opened Android once; permission is now on');
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => __mock.notified.length) >= 1, 'the run carried on by itself and posted the notification: ' + await p.evaluate(() => JSON.stringify(__mock.notified)));

  const real = errs.filter((e) => !/favicon|net::ERR/.test(e)); ok(real.length === 0, 'no console errors' + (real.length ? ': ' + real.join(' | ').slice(0, 300) : ''));
  await b.close();
})();
