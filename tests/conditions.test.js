const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const dev = { hp: false, screenOn: true, locked: false, dnd: false, app: 'com.instagram.android', charging: true, level: 50, ssid: 'HomeWiFi', connected: true, calls: 0 };
globalThis.FlowBridge = { deviceStart: (id, req) => { const r = JSON.parse(req); dev.calls++; const a = r.action === 'battery.details' ? { ok: true, level: dev.level, charging: dev.charging } : r.action === 'screen.state' ? { ok: true, on: dev.screenOn, locked: dev.locked } : r.action === 'device.info' ? { ok: true, dnd: dev.dnd } : r.action === 'audio.route' ? { ok: true, headphones: dev.hp } : r.action === 'app.current' ? { ok: true, package: dev.app, name: 'Instagram' } : { ok: true, connected: dev.connected, ssid: dev.ssid }; setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify(a)), 1); }, httpCancel: () => {} };
const at = (h, m, d) => { const x = new Date(2026, 11, 14 + (d || 0), h, m); return x; }; // 14 Dec 2026 is a Monday
test('time window, including past midnight', async () => {
  const c = { onlyFrom: '08:00', onlyTo: '22:00' };
  assert.equal(await F.checkConditions(c, at(9, 0)), ''); assert.notEqual(await F.checkConditions(c, at(23, 0)), '');
  const n = { onlyFrom: '22:00', onlyTo: '06:00' };
  assert.equal(await F.checkConditions(n, at(23, 30)), ''); assert.equal(await F.checkConditions(n, at(5, 59)), ''); assert.notEqual(await F.checkConditions(n, at(12, 0)), '');
});
test('days', async () => {
  assert.equal(await F.checkConditions({ onlyDays: 'weekdays' }, at(9, 0, 0)), ''); assert.notEqual(await F.checkConditions({ onlyDays: 'weekdays' }, at(9, 0, 5)), '');
  assert.equal(await F.checkConditions({ onlyDays: 'weekends' }, at(9, 0, 6)), ''); assert.notEqual(await F.checkConditions({ onlyDays: 'weekends' }, at(9, 0, 0)), '');
});
test('charging, battery and Wi-Fi are read from the phone', async () => {
  dev.charging = true; dev.level = 50; dev.ssid = 'HomeWiFi'; dev.connected = true;
  assert.equal(await F.checkConditions({ onlyCharging: 'yes', onlyBattery: 20, onlyWifi: 'home' }), '');
  assert.match(await F.checkConditions({ onlyCharging: 'no' }), /charging/);
  assert.match(await F.checkConditions({ onlyBattery: 80 }), /below/);
  assert.match(await F.checkConditions({ onlyWifi: 'Office' }), /Wi-Fi/);
  dev.connected = false; assert.match(await F.checkConditions({ onlyWifi: 'Home' }), /Wi-Fi/);
});
test('nothing set = no phone calls', async () => { dev.calls = 0; assert.equal(await F.checkConditions({ onlyDays: 'any', onlyCharging: 'any' }), ''); assert.equal(dev.calls, 0); });
test('only(...) works after any trigger and round-trips', () => {
  for (const when of ['every 5 minutes', 'at "08:00"', 'when cron "0 9 * * *"', 'when phone.event(event: "unlocked")', 'when battery.level < 20']) {
    const r = F.compile('workflow "A" {\n ' + when + '\n only(from: "08:00", to: "22:00", days: "weekdays", charging: "yes", battery: 20, wifi: "Home")\n log "x"\n}');
    assert.ok(r.ok, when + JSON.stringify(r.diagnostics));
    const t = r.ir.nodes.find((n) => n.kind === 'trigger'); assert.equal(t.config.onlyFrom, '08:00'); assert.equal(t.config.onlyBattery, 20);
    const src = F.decompile(r.ir).source; assert.match(src, /only\(from: "08:00", to: "22:00", days: "weekdays", charging: "yes", battery: 20, wifi: "Home"\)/);
    assert.ok(F.compile(src).ok, src);
  }
  const bad = F.compile('workflow "A" {\n every 5 minutes\n only(colour: "red")\n log "x"\n}'); assert.ok(!bad.ok);
});
test('manual and error triggers have no conditions; a blocked trigger does not run', async () => {
  assert.ok(!F.MANIFESTS['trigger.manual'].fields.some((f) => f.k === 'onlyFrom')); assert.ok(F.MANIFESTS['trigger.cron'].fields.some((f) => f.k === 'onlyFrom'));
  const r = F.compile('workflow "Blocked" {\n when phone.event(event: "unlocked")\n only(battery: 99)\n log "ran"\n}'); dev.level = 10; dev.charging = false;
  F.store.saveWorkflow(r.ir); F.store.setEnabled(r.ir.workflow.id, true);
  const before = F.store.execIndex().length; const out = await F.triggers.fire(r.ir.workflow.id, { type: 'phone' });
  assert.equal(out, undefined); assert.equal(F.store.execIndex().length, before);
  dev.level = 100; const out2 = await F.triggers.fire(r.ir.workflow.id, { type: 'phone' }); assert.equal(out2.status, 'SUCCEEDED');
});

test('screen, Do Not Disturb, app open and saved value', async () => {
  Object.assign(dev, { screenOn: true, locked: false, dnd: false, app: 'com.instagram.android' });
  assert.equal(await F.checkConditions({ onlyScreen: 'on', onlyDnd: 'off', onlyApp: 'instagram' }), '');
  assert.match(await F.checkConditions({ onlyScreen: 'off' }), /screen is on/);
  dev.locked = true; assert.match(await F.checkConditions({ onlyScreen: 'unlocked' }), /locked/); dev.locked = false;
  assert.match(await F.checkConditions({ onlyDnd: 'on' }), /Do Not Disturb is off/); dev.dnd = true; assert.equal(await F.checkConditions({ onlyDnd: 'on' }), '');
  assert.match(await F.checkConditions({ onlyApp: 'whatsapp' }), /not open/);
  assert.equal(await F.checkConditions({ onlyScreen: 'any', onlyDnd: 'any' }), '');
  F.store.kvSet('wfX', 'mode', 'work');
  assert.equal(await F.checkConditions({ onlyKey: 'mode', onlyValue: 'work' }, undefined, 'wfX'), '');
  assert.match(await F.checkConditions({ onlyKey: 'mode', onlyValue: 'home' }, undefined, 'wfX'), /saved value/);
});
test('new only(...) keys round-trip', () => {
  const r = F.compile('workflow "A" {\n every 5 minutes\n only(screen: "on", dnd: "off", app: "instagram", saved: "mode", is: "work")\n log "x"\n}');
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); const src = F.decompile(r.ir).source; assert.match(src, /only\(screen: "on", dnd: "off", app: "instagram", saved: "mode", is: "work"\)/); assert.ok(F.compile(src).ok);
});

test('headphones and any-of matching', async () => {
  Object.assign(dev, { hp: false, screenOn: false, dnd: false });
  assert.match(await F.checkConditions({ onlyHeadphones: 'yes' }), /no headphones/);
  dev.hp = true; assert.equal(await F.checkConditions({ onlyHeadphones: 'yes' }), ''); assert.match(await F.checkConditions({ onlyHeadphones: 'no' }), /connected/);
  assert.match(await F.checkConditions({ onlyScreen: 'on', onlyDnd: 'on', onlyMatch: 'any' }), /none of the conditions/);
  dev.dnd = true; assert.equal(await F.checkConditions({ onlyScreen: 'on', onlyDnd: 'on', onlyMatch: 'any' }), '');
  assert.match(await F.checkConditions({ onlyScreen: 'on', onlyDnd: 'on' }), /screen is off/);
  assert.equal(await F.checkConditions({ onlyMatch: 'any' }), '');
});
