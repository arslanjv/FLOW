/* Flow: phone actions. Each step asks the Android app to do one real thing: send a text, flip the flashlight, set the volume,
 * read a sensor, reply to a WhatsApp notification, press a button on screen. The Android side is Device.java and FlowAccess.java. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { FlowError, def } = F;
  const { str, need, trim } = F.kit;
  const ACC = (k) => 'android.access.' + k;
  const NAME = (req) => ({ k: 'saveAs', label: 'Save result as', t: 'name', req: !!req, ph: 'variable name', help: 'Later steps can use this name in expressions.' });
  const sel = (k, label, opts, d, help) => ({ k, label, t: 'select', def: d === undefined ? opts[0][0] : d, opts, help });
  const txt = (k, label, ph, help, req) => ({ k, label, t: 'text', req: !!req, ph, help });
  const num = (k, label, d, min, max, help) => ({ k, label, t: 'number', def: d, min, max, help });
  const STREAMS = [['music', 'Media'], ['ring', 'Ringtone'], ['alarm', 'Alarm'], ['notification', 'Notifications'], ['call', 'Call'], ['system', 'System sounds']];
  const iso = (v, what) => { if (typeof v === 'number' && isFinite(v)) return v; const t = Date.parse(String(v || '')); if (!isFinite(t)) throw new FlowError('D011', '“' + what + '” must be a date and time such as 2026-12-24 09:30.'); return t; };

  /* P: one phone step. cfg keys named like the Android request fields are sent as they are; `build` can reshape them. */
  function P(m, build, post) {
    m.kind = 'action'; m.targets = ['device']; m.sideEffects = m.sideEffects || ['device']; m.fields = (m.fields || []).concat([NAME(m.saveRequired)]);
    m.requires = (m.requires || []).concat((m.access || []).map(ACC)); m.fn = m.fn || m.type.replace(/^phone\./, 'phone.');
    def(m);
    F.CONNECTOR_FNS[m.fn] = m.type;
    F.CONNECTORS[m.type] = { label: m.label, async: true, run: async (c, io) => {
      const req = build ? build(c) : Object.assign({}, c);
      delete req.saveAs; req.action = m.action;
      const out = await io.device(req);
      delete out.ok;
      return post ? post(out, c) : out;
    } };
  }

  /* ---------- Calls and texts ---------- */
  const CT = 'Calls & texts';
  P({ type: 'phone.sms_send', category: CT, label: 'Send a text message', icon: 'message', action: 'sms.send', access: ['sendSms'], sideEffects: ['device', 'cost'],
    doc: 'Sends a real SMS from this phone’s SIM, in the background, without opening any app. Your carrier’s text rates apply. Long messages are split automatically.',
    fields: [txt('to', 'To (number)', '+15551234567', 'With the country code.', true), { k: 'text', label: 'Message', t: 'longtext', req: true, help: 'Use ${variable} to insert values. Up to 1000 characters.' }],
    summary: (c) => 'SMS to ' + trim(str(c.to), 14) });
  P({ type: 'phone.sms_read', category: CT, label: 'Read text messages', icon: 'message', action: 'sms.read', access: ['readSms'], sideEffects: [],
    doc: 'Reads recent text messages from the inbox (or the sent folder). Gives items (from, text, time) and count.',
    fields: [sel('box', 'Folder', [['inbox', 'Inbox'], ['sent', 'Sent']]), txt('from', 'From contains', '', 'Optional.'), txt('contains', 'Text contains', '', 'Optional.'), num('limit', 'How many', 10, 1, 100)],
    summary: (c) => 'Read ' + (c.limit || 10) + ' texts' });
  P({ type: 'phone.call_start', category: CT, label: 'Call a number', icon: 'phone', action: 'call.start', access: ['phoneActions'], sideEffects: ['device', 'cost'], fn: 'phone.call',
    doc: 'Places a phone call right now (the Phone permission is needed). To only open the dialer with the number filled in, use “Dial a number”.',
    fields: [txt('number', 'Number', '+15551234567', '', true)], summary: (c) => 'Call ' + trim(str(c.number), 14) });
  P({ type: 'phone.call_end', category: CT, label: 'Hang up a call', icon: 'phone', action: 'call.end', access: ['phoneActions'], fn: 'phone.hangup',
    doc: 'Ends the call that is in progress. Needs Android 9 or newer.', fields: [], summary: () => 'End the call' });
  P({ type: 'phone.call_answer', category: CT, label: 'Answer a ringing call', icon: 'phone', action: 'call.answer', access: ['phoneActions'], fn: 'phone.answer',
    doc: 'Answers the call that is ringing. Needs Android 8 or newer.', fields: [], summary: () => 'Answer the call' });
  P({ type: 'phone.call_log', category: CT, label: 'Read the call log', icon: 'phone', action: 'call.log', access: ['calls'], sideEffects: [], fn: 'phone.calllog',
    doc: 'Reads recent calls: number, name, kind (incoming, outgoing, missed), time and length in seconds.',
    fields: [sel('kind', 'Which calls', [['any', 'All'], ['missed', 'Missed'], ['incoming', 'Incoming'], ['outgoing', 'Outgoing']]), txt('number', 'Number contains', '', 'Optional.'), num('limit', 'How many', 10, 1, 100)],
    summary: (c) => 'Call log · ' + (c.kind || 'any') });
  P({ type: 'phone.contact_find', category: CT, label: 'Find a contact', icon: 'user', action: 'contacts.find', access: ['contacts'], sideEffects: [], fn: 'phone.contact',
    doc: 'Looks up contacts by name or number. Gives items (name, number), count and first. Handy to turn a name into a number before sending a text.',
    fields: [txt('query', 'Name or number contains', 'Sara', 'Leave empty to list contacts.'), num('limit', 'How many', 10, 1, 100)],
    summary: (c) => 'Find ' + trim(str(c.query) || 'contacts', 16) });
  P({ type: 'phone.contact_add', category: CT, label: 'Add a contact', icon: 'user', action: 'contacts.add', access: ['overlay'], fn: 'phone.contact_add',
    doc: 'Opens Android’s new-contact screen with the details filled in. You press Save. (Android does not allow saving silently without the Contacts permission; this way needs none.)',
    fields: [txt('name', 'Name'), txt('phone', 'Phone'), txt('email', 'Email')], summary: (c) => 'New contact ' + trim(str(c.name), 14) });
  const APPS = [['', 'Let me choose (share sheet)'], ['com.whatsapp', 'WhatsApp'], ['com.whatsapp.w4b', 'WhatsApp Business'], ['com.google.android.apps.messaging', 'Google Messages'], ['org.telegram.messenger', 'Telegram'], ['org.thoughtcrime.securesms', 'Signal'], ['other', 'Another app (type its name)']];
  P({ type: 'phone.share', category: CT, label: 'Share to an app', icon: 'send', action: 'share.text', access: ['overlay'], fn: 'phone.share',
    doc: 'Opens Android’s share sheet, or sends straight to one app (WhatsApp, Telegram, Signal…), with text and/or a picture, video, recording or any file (up to 100 MB). Use it after “Take a photo” or “Record audio”. For WhatsApp, Google Messages and email there are dedicated steps with the number or address, and “Flow taps Send for me”. You tap Send inside the other app. The file is copied for that one share and removed after a day.',
    fields: [
      { k: 'text', label: 'Text', t: 'longtext', help: 'Needed unless you attach a file. With a file it becomes the caption.' },
      txt('subject', 'Subject', '', 'Optional.'),
    ].concat(F.ATTACH_FIELDS(), [
      { k: 'package', label: 'Share with', t: 'select', def: '', opts: APPS },
      { k: 'otherPackage', label: 'App name (package)', t: 'text', req: true, ph: 'org.telegram.messenger', when: { package: 'other' }, help: 'The Android package name of the app.' },
      txt('to', 'To (number)', '923001234567', 'Optional. WhatsApp opens that chat directly. Digits with the country code.'),
    ]),
    summary: (c) => 'Share ' + trim(str(c.path || c.text), 16) }, (c) => { const o = Object.assign({}, c); o.package = c.package === 'other' ? str(c.otherPackage) : str(c.package); return o; });
  { const base = F.CONNECTORS['phone.share'].run;
    F.CONNECTORS['phone.share'].run = async (c, io) => {
      const att = F.attachment(c);
      if (!att) { if (!str(c.text).trim()) throw new FlowError('C003', 'Add some text or an attachment to share.'); return base(c, io); }
      const pkg = c.package === 'other' ? str(c.otherPackage) : str(c.package);
      const out = await io.device(Object.assign({ action: 'share.file', package: pkg, to: str(c.to), subject: str(c.subject), text: str(c.text) }, att));
      return out;
    }; }
  // The first version of file sharing was its own step; it now lives inside “Share to an app” and the messaging steps. Saved workflows that use it keep working.
  P({ type: 'phone.share_file', category: CT, label: 'Send a file or picture', icon: 'send', action: 'share.file', access: ['overlay'], fn: 'phone.share_file', hidden: true, mergedInto: 'phone.share',
    doc: 'Older step. Use “Share to an app”, “WhatsApp chat (free)”, “SMS draft”, “Email draft” or “Send email (SMTP)” instead: they all take an attachment now.',
    fields: [
      sel('where', 'File is in', [['flow', 'Flow’s own folder'], ['downloads', 'Downloads'], ['documents', 'Documents'], ['pictures', 'Pictures'], ['custom', 'A folder I pick…']], 'flow', ''),
      { k: 'folder', label: 'Folder', t: 'text', pick: 'folder', when: { where: 'custom' }, req: true, ph: 'Tap Choose to pick a folder' },
      { k: 'path', label: 'File', t: 'text', req: true, ph: 'photos/door.jpg' },
      { k: 'package', label: 'Send with', t: 'select', def: '', opts: [['', 'Let me choose the app (share sheet)'], ['com.whatsapp', 'WhatsApp'], ['com.whatsapp.w4b', 'WhatsApp Business'], ['com.google.android.apps.messaging', 'Google Messages'], ['org.telegram.messenger', 'Telegram'], ['org.thoughtcrime.securesms', 'Signal'], ['com.google.android.gm', 'Gmail']] },
      txt('to', 'To (number)', '923001234567', ''),
      { k: 'text', label: 'Caption or message', t: 'longtext' },
      sel('autoSend', 'Send button', [['', 'I tap Send myself'], ['true', 'Flow taps Send for me']], '', ''),
    ],
    summary: (c) => 'Send ' + trim(str(c.path), 18) }, (c) => { const o = Object.assign({}, c); o.path = String(c.path == null ? '' : c.path); return o; });
  { const base = F.CONNECTORS['phone.share_file'].run;
    F.CONNECTORS['phone.share_file'].run = async (c, io) => {
      const auto = c.autoSend === 'true' || c.autoSend === true;
      const known = /^com\.whatsapp/.test(c.package || '') ? F.SEND_BUTTONS.whatsapp : /messaging/.test(c.package || '') ? F.SEND_BUTTONS.messages : null;
      if (auto && !known) throw new FlowError('C041', 'Flow can press Send only in WhatsApp, WhatsApp Business and Google Messages.', null, 'Pick one of those under “Send with”, or choose “I tap Send myself”.');
      if (auto) await io.device({ action: 'ui.read' });
      const out = await base(c, io);
      if (auto) { await F.autoTapSend(io, known); out.sent = true; }
      return out;
    }; }
  P({ type: 'phone.notif_list', category: CT, label: 'List notifications', icon: 'bell', action: 'notif.list', access: ['listener'], sideEffects: [], fn: 'phone.notifications',
    doc: 'Lists what other apps are showing in the notification shade right now: key, app, title, text and whether it has a reply box.',
    fields: [txt('package', 'App contains', 'whatsapp', 'Optional. Part of the package name.'), num('limit', 'How many', 20, 1, 100)], summary: (c) => 'Notifications' + (c.package ? ' · ' + trim(str(c.package), 12) : '') });
  P({ type: 'phone.notif_reply', category: CT, label: 'Reply to a notification', icon: 'send', action: 'notif.reply', access: ['listener'], fn: 'phone.reply', sideEffects: ['device', 'cost'],
    doc: 'Types a reply into a chat notification’s reply box, the same as the “Reply” button in the shade. Works for WhatsApp, Telegram, Messages and others while the notification is still showing. After a Notification trigger, leave “Notification key” as ${trigger.key} to answer exactly that message.',
    fields: [txt('key', 'Notification key', '${trigger.key}', 'Use ${trigger.key} after a Notification trigger.'), txt('package', 'Or latest from app', 'whatsapp', 'Used when no key is given.'), txt('title', 'Sender contains', '', 'Optional.'), { k: 'text', label: 'Reply', t: 'longtext', req: true }],
    summary: (c) => 'Reply “' + trim(str(c.text), 16) + '”' });
  P({ type: 'phone.notif_dismiss', category: CT, label: 'Dismiss notifications', icon: 'trash', action: 'notif.dismiss', access: ['listener'], fn: 'phone.dismiss',
    doc: 'Swipes away one notification (by key, or the latest from an app), or all of them.',
    fields: [txt('key', 'Notification key', '${trigger.key}'), txt('package', 'Or latest from app', ''), sel('all', 'Dismiss', [['', 'just that one'], ['true', 'everything']], '')],
    summary: (c) => c.all === 'true' ? 'Dismiss all' : 'Dismiss one' }, (c) => Object.assign({}, c, { all: c.all === 'true' || c.all === true }));
  P({ type: 'phone.notif_open', category: CT, label: 'Open a notification', icon: 'play', action: 'notif.open', access: ['listener'], fn: 'phone.notif_open',
    doc: 'Taps a notification, which opens whatever it opens.', fields: [txt('key', 'Notification key', '${trigger.key}'), txt('package', 'Or latest from app', '')], summary: () => 'Tap a notification' });
  P({ type: 'phone.notif_press', category: CT, label: 'Press a notification button', icon: 'play', action: 'notif.press', access: ['listener'], fn: 'phone.notif_press',
    doc: 'Presses one of the buttons on a notification, such as “Mark as read”, “Archive” or “Snooze”.',
    fields: [txt('key', 'Notification key', '${trigger.key}'), txt('package', 'Or latest from app', ''), txt('button', 'Button text', 'Mark as read', '', true)], summary: (c) => 'Press “' + trim(str(c.button), 14) + '”' });

  /* ---------- Device control ---------- */
  const DC = 'Device control';
  P({ type: 'phone.flashlight', category: DC, label: 'Flashlight', icon: 'sun', action: 'flashlight', fn: 'phone.flashlight',
    doc: 'Turns the camera flashlight on or off, flips it, or blinks it. “Turn off after” switches it off by itself.',
    fields: [sel('mode', 'Do', [['on', 'turn on'], ['off', 'turn off'], ['toggle', 'flip'], ['blink', 'blink']]), num('seconds', 'Turn off after (s)', 0, 0, 600, '0 keeps it on. Only for “turn on”.'), num('times', 'Blinks', 3, 1, 20, 'Only for “blink”.'), num('ms', 'Blink speed (ms)', 250, 80, 2000)],
    summary: (c) => 'Flashlight ' + (c.mode || 'on') });
  P({ type: 'phone.volume_set', category: DC, label: 'Set the volume', icon: 'volume', action: 'volume.set', fn: 'phone.volume',
    doc: 'Sets a volume to a percentage, or mutes and unmutes it. If Android refuses (Do Not Disturb is on), allow Do Not Disturb access in Settings → Connections and access.',
    fields: [sel('stream', 'Volume', STREAMS), sel('change', 'Do', [['set', 'set to a level'], ['mute', 'mute'], ['unmute', 'unmute']]), num('percent', 'Level (%)', 50, 0, 100)],
    summary: (c) => (c.change === 'mute' ? 'Mute ' : c.change === 'unmute' ? 'Unmute ' : (c.percent == null ? 50 : c.percent) + '% ') + (c.stream || 'music') });
  P({ type: 'phone.volume_get', category: DC, label: 'Read a volume', icon: 'volume', action: 'volume.get', sideEffects: [], fn: 'phone.volume_get',
    doc: 'Reads a volume as percent, level and max.', fields: [sel('stream', 'Volume', STREAMS)], summary: (c) => 'Read ' + (c.stream || 'music') + ' volume' });
  P({ type: 'phone.ringer', category: DC, label: 'Sound mode', icon: 'bell', action: 'ringer', access: ['dnd'], fn: 'phone.ringer',
    doc: 'Switches between normal, vibrate and silent. Silent needs Do Not Disturb access on most phones.', fields: [sel('mode', 'Mode', [['normal', 'Normal'], ['vibrate', 'Vibrate'], ['silent', 'Silent']])], summary: (c) => 'Sound: ' + (c.mode || 'normal') });
  P({ type: 'phone.dnd', category: DC, label: 'Do Not Disturb', icon: 'bell', action: 'dnd', access: ['dnd'], fn: 'phone.dnd',
    doc: 'Turns Do Not Disturb on or off. Needs “Do Not Disturb access” for Flow.', fields: [sel('mode', 'Set to', [['off', 'off (allow everything)'], ['priority', 'priority only'], ['alarms', 'alarms only'], ['none', 'total silence']])], summary: (c) => 'DND ' + (c.mode || 'off') });
  P({ type: 'phone.brightness', category: DC, label: 'Screen brightness', icon: 'sun', action: 'brightness', access: ['writeSettings'], fn: 'phone.brightness',
    doc: 'Sets the screen brightness, or turns automatic brightness on. Can also change how long the screen stays on. Needs “Modify system settings” for Flow.',
    fields: [sel('mode', 'Mode', [['manual', 'set a level'], ['auto', 'automatic']]), num('percent', 'Level (%)', 50, 0, 100), num('timeoutSeconds', 'Screen off after (s)', 0, 0, 1800, '0 leaves it alone.')],
    summary: (c) => c.mode === 'auto' ? 'Auto brightness' : 'Brightness ' + (c.percent == null ? 50 : c.percent) + '%' });
  P({ type: 'phone.radio', category: DC, label: 'Wi-Fi, Bluetooth and more', icon: 'wifi', action: 'radio.set', fn: 'phone.radio', requires: [], sideEffects: ['device'],
    doc: 'Switches Wi-Fi, Bluetooth, mobile data, NFC, airplane mode, location or hotspot. Honest limits: Android 10 and newer do not let ordinary apps switch Wi-Fi, and Android 13 and newer do not for Bluetooth. With the method “Android”, Flow tries and, if Android refuses, opens the right panel for you. With “Root” (rooted phones only) Flow switches anything silently. Mobile data, NFC, airplane, location and hotspot need Root.',
    fields: [sel('radio', 'Switch', [['wifi', 'Wi-Fi'], ['bluetooth', 'Bluetooth'], ['mobiledata', 'Mobile data (root)'], ['nfc', 'NFC (root)'], ['airplane', 'Airplane mode (root)'], ['location', 'Location (root)'], ['hotspot', 'Hotspot (root)']]), sel('state', 'To', [['on', 'on'], ['off', 'off']]), sel('method', 'Method', [['auto', 'Android (may open a panel)'], ['root', 'Root']])],
    summary: (c) => (c.radio || 'wifi') + ' ' + (c.state || 'on') });
  P({ type: 'phone.state', category: DC, label: 'Read phone state', icon: 'info', action: 'state.read', sideEffects: [], fn: 'phone.state',
    doc: 'Reads many switches at once: wifi, bluetooth, airplane, mobileData, location, powerSave, dnd, ringer, nfc, torch. Use it in a condition such as phone.wifi.', fields: [], summary: () => 'Wi-Fi, Bluetooth, DND…' });
  P({ type: 'phone.setting_get', category: DC, label: 'Read an Android setting', icon: 'settings', action: 'settings.get', sideEffects: [], fn: 'phone.setting_get',
    doc: 'Reads one value from Android’s system, secure or global settings table (for example screen_brightness, or adb_enabled).', fields: [sel('namespace', 'Table', [['system', 'system'], ['secure', 'secure'], ['global', 'global']]), txt('key', 'Name', 'screen_off_timeout', '', true)], summary: (c) => 'Read ' + trim(str(c.key), 20) });
  P({ type: 'phone.setting_put', category: DC, label: 'Change an Android setting', icon: 'settings', action: 'settings.put', fn: 'phone.setting_put',
    doc: 'Writes one Android setting. “system” needs Modify system settings. “secure” and “global” need either Root, or a one-time permission grant from a computer: adb shell pm grant app.flow android.permission.WRITE_SECURE_SETTINGS (Flow does not ask for this itself).',
    fields: [sel('namespace', 'Table', [['system', 'system'], ['secure', 'secure'], ['global', 'global']]), txt('key', 'Name', 'font_scale', '', true), txt('value', 'Value', '1.15', '', true), sel('method', 'Method', [['auto', 'Android'], ['root', 'Root']])],
    access: [], summary: (c) => trim(str(c.key), 18) + ' = ' + trim(str(c.value), 10) });
  P({ type: 'phone.power', category: DC, label: 'Power: reboot or shut down', icon: 'power', action: 'power', fn: 'phone.power', sideEffects: ['device', 'destructive'],
    doc: 'Restarts, shuts down or locks the phone. Root only. Use with care: a workflow that restarts the phone on every run will restart it forever.',
    fields: [sel('mode', 'Do', [['reboot', 'restart'], ['shutdown', 'shut down'], ['recovery', 'restart into recovery'], ['lock', 'lock the screen (root)']])], summary: (c) => 'Power: ' + (c.mode || 'reboot') });
  P({ type: 'phone.wake', category: DC, label: 'Wake the screen', icon: 'sun', action: 'screen.wake', fn: 'phone.wake',
    doc: 'Turns the screen on for a while. It does not unlock the phone.', fields: [num('seconds', 'Keep on for (s)', 10, 1, 300)], summary: (c) => 'Wake ' + (c.seconds || 10) + ' s' });
  P({ type: 'phone.screen', category: DC, label: 'Read screen state', icon: 'info', action: 'screen.state', sideEffects: [], fn: 'phone.screen',
    doc: 'Gives on (screen is lit), locked, orientation, brightness, timeoutSeconds, width and height.', fields: [], summary: () => 'Screen on? locked?' });
  P({ type: 'phone.vibrate_pattern', category: DC, label: 'Vibrate in a pattern', icon: 'vibrate', action: 'vibrate.pattern', fn: 'phone.buzz',
    doc: 'Vibrates in a rhythm. Numbers are milliseconds: pause, buzz, pause, buzz… “0,200,100,200” is two short buzzes.', fields: [txt('pattern', 'Pattern', '0,200,100,200', '', true)], summary: (c) => 'Buzz ' + trim(str(c.pattern), 18) });
  P({ type: 'phone.alarm', category: DC, label: 'Set an alarm', icon: 'clock', action: 'alarm.set', access: ['overlay'], fn: 'phone.alarm',
    doc: 'Adds an alarm in your clock app without opening it. Days: names like mon,tue,fri for a repeat; empty rings once.',
    fields: [num('hour', 'Hour (0–23)', 7, 0, 23), num('minute', 'Minute', 0, 0, 59), txt('label', 'Label'), txt('days', 'Repeat on', 'mon,tue,wed,thu,fri', 'Optional.')], summary: (c) => 'Alarm ' + String(c.hour == null ? 7 : c.hour).padStart(2, '0') + ':' + String(c.minute || 0).padStart(2, '0') });
  P({ type: 'phone.timer', category: DC, label: 'Start a timer', icon: 'clock', action: 'timer.set', access: ['overlay'], fn: 'phone.timer',
    doc: 'Starts a countdown timer in your clock app.', fields: [num('seconds', 'Seconds', 60, 1, 86400), txt('label', 'Label')], summary: (c) => 'Timer ' + (c.seconds || 60) + ' s' });

  /* ---------- Phone data ---------- */
  const PD = 'Phone data';
  P({ type: 'phone.info', category: PD, label: 'Device information', icon: 'info', action: 'device.info', sideEffects: [], fn: 'phone.info',
    doc: 'Model, Android version, language, time zone, uptime, memory and storage (free and total), CPU cores.', fields: [], summary: () => 'Model, memory, storage' });
  P({ type: 'phone.battery', category: PD, label: 'Battery details', icon: 'battery', action: 'battery.details', sideEffects: [], fn: 'phone.battery',
    doc: 'Level, charging, status, plugged (AC, USB, wireless), health, temperatureC, voltageMV.', fields: [], summary: () => 'Level, health, heat' });
  P({ type: 'phone.wifi_info', category: PD, label: 'Wi-Fi and IP address', icon: 'wifi', action: 'wifi.info', sideEffects: [], fn: 'phone.wifi',
    doc: 'Gives enabled, connected, ssid, signalDbm, speedMbps and ip. The network name needs the Location permission with Location switched on, and “Location all the time” when the screen is off (Android’s rule).', fields: [], summary: () => 'Network name, IP' });
  P({ type: 'phone.bluetooth_paired', category: PD, label: 'Paired Bluetooth devices', icon: 'info', action: 'bluetooth.paired', access: ['bluetooth'], sideEffects: [], fn: 'phone.paired',
    doc: 'Lists devices this phone is paired with.', fields: [], summary: () => 'Paired devices' });
  P({ type: 'phone.sensor', category: PD, label: 'Read a sensor', icon: 'info', action: 'sensor.read', sideEffects: [], fn: 'phone.sensor',
    doc: 'Reads one value from a sensor: light (lux), proximity (cm), pressure (hPa), humidity, temperature, accelerometer, gyroscope or magnetic field. Not every phone has every sensor. On Android 9 and newer, accelerometer, gyroscope and pressure may stay silent while Flow is in the background unless “Keep running in background” is on.',
    fields: [sel('sensor', 'Sensor', [['light', 'Light'], ['proximity', 'Proximity'], ['pressure', 'Air pressure'], ['humidity', 'Humidity'], ['temperature', 'Room temperature'], ['accelerometer', 'Accelerometer'], ['gyroscope', 'Gyroscope'], ['magnetic', 'Magnetic field']]), num('timeoutSeconds', 'Wait up to (s)', 3, 1, 10)],
    summary: (c) => 'Sensor: ' + (c.sensor || 'light') });
  P({ type: 'phone.location', category: PD, label: 'Where am I', icon: 'map', action: 'location.get', access: ['location', 'backgroundLocation'], sideEffects: [], fn: 'phone.where',
    doc: 'Gives the phone’s current lat, lon, accuracy (m), time and a mapsUrl link. “Look up the address” adds address and city when the phone has a geocoder. Needs the Location permission.',
    fields: [num('maxAgeSeconds', 'Accept a position up to (s) old', 120, 0, 3600), num('timeoutSeconds', 'Wait up to (s)', 25, 3, 90), { k: 'address', label: 'Look up the address', t: 'select', def: '', opts: [['', 'no'], ['true', 'yes']] }],
    summary: () => 'Current position' }, null);
  P({ type: 'phone.calendar_events', category: PD, label: 'Read calendar events', icon: 'clock', action: 'calendar.events', access: ['calendar'], sideEffects: [], fn: 'phone.events',
    doc: 'Lists upcoming events from the phone’s calendars (Google Calendar, Exchange, anything synced). Gives items (title, start, end, location) and next.', fields: [num('days', 'Look ahead (days)', 7, 1, 365), num('limit', 'How many', 20, 1, 100)], summary: (c) => 'Events in ' + (c.days || 7) + ' days' });
  P({ type: 'phone.calendar_add', category: PD, label: 'Add a calendar event', icon: 'clock', action: 'calendar.add', access: ['calendar'], fn: 'phone.event_add',
    doc: 'Adds an event straight into the phone’s calendar. Start is a date and time such as 2026-12-24 09:30 (your local time).',
    fields: [txt('title', 'Title', '', '', true), txt('start', 'Starts', '2026-12-24 09:30', 'Local time.', true), num('minutes', 'Length (minutes)', 60, 1, 1440), txt('location', 'Place'), { k: 'notes', label: 'Notes', t: 'longtext' }, sel('remind', 'Reminder', [['', 'none'], ['true', 'yes']], ''), num('reminderMinutes', 'Remind me (minutes before)', 15, 0, 10080, 'Only with a reminder.')],
    summary: (c) => 'Event ' + trim(str(c.title), 18) }, null);
  P({ type: 'phone.apps', category: PD, label: 'List installed apps', icon: 'app', action: 'app.list', sideEffects: [], fn: 'phone.apps',
    doc: 'Lists apps with their package names (needed by “Open an app”).', fields: [txt('contains', 'Name contains', ''), sel('which', 'Which apps', [['user', 'installed by you'], ['all', 'all, with system apps']])], summary: (c) => 'Apps' + (c.contains ? ' · ' + trim(str(c.contains), 12) : '') });
  P({ type: 'phone.app_info', category: PD, label: 'Is an app installed', icon: 'app', action: 'app.info', sideEffects: [], fn: 'phone.app_info',
    doc: 'Gives installed, name, version, installedAt and updatedAt for a package.', fields: [txt('package', 'Package', 'com.whatsapp', '', true)], summary: (c) => trim(str(c.package), 24) });

  P({ type: 'phone.screen_time', category: PD, label: 'App screen time', icon: 'clock', action: 'usage.stats', access: ['usage'], sideEffects: [], fn: 'phone.screen_time',
    doc: 'How long an app was on screen today, or in the last few minutes. Result: seconds, minutes, sessions (separate times it was opened), inFront (is it open right now). Leave the package empty to get the busiest apps instead (items, each with name, package, minutes). Needs “Usage access”. Android only keeps this for the last few days.',
    fields: [Object.assign(txt('package', 'App', 'com.instagram.android', 'Leave empty for the busiest apps.'), { pick: 'app' }), sel('window', 'Count', [['today', 'since midnight'], ['minutes', 'the last few minutes']], 'today'), num('minutes', 'How many minutes', 15, 1, 10080, 'Only for “the last few minutes”.')],
    summary: (c) => 'Screen time ' + (c.package ? trim(str(c.package), 22) : 'all apps') }, null);
  P({ type: 'phone.current_app', category: PD, label: 'App in front', icon: 'app', action: 'app.current', access: ['usage'], sideEffects: [], fn: 'phone.current_app',
    doc: 'Which app is on screen right now. Result: package, name, none (true when nothing is open, for example the screen is off). Needs “Usage access”. Checking it every few seconds is how a workflow can notice a given app opening.',
    fields: [], summary: () => 'App in front' }, null);

  P({ type: 'phone.popup', category: PD, label: 'Show a message over everything', icon: 'bell', action: 'overlay.show', access: ['overlay'], fn: 'phone.popup',
    doc: 'Shows a message on top of whatever app is open, with up to 3 buttons. The workflow waits until a button is tapped (or the time runs out) and then continues. Result: button (the text tapped), index (0, 1, 2), timedOut. “Full screen” covers the whole screen, for example for a time-limit block. Needs “Display over other apps”.',
    fields: [txt('title', 'Title', 'Time is up'), { k: 'message', label: 'Message', t: 'longtext', req: true, ph: 'You have used your 15 minutes of Instagram today.' }, txt('buttons', 'Buttons', 'OK', 'Separate with commas, up to 3. Empty = OK.'),
      sel('style', 'Look', [['card', 'Card in the middle'], ['full', 'Full screen']], 'card'), sel('wait', 'Wait for a tap', [['yes', 'Yes, wait for a button'], ['no', 'No, carry on at once']], 'yes'), num('timeout', 'Give up after (seconds)', 0, 0, 600, '0 = wait up to 5 minutes.')],
    summary: (c) => 'Popup ' + trim(str(c.title || c.message), 20) }, null);
  P({ type: 'phone.popup_close', category: PD, label: 'Close the message', icon: 'bell', action: 'overlay.hide', fn: 'phone.popup_close', doc: 'Removes a message shown by “Show a message over everything” that is still on screen.', fields: [], summary: () => 'Close popup' }, null);

  /* App limit: watches one app while it is in front and blocks it once today's time is used up. */
  const limitGen = {};
  P({ type: 'phone.app_limit', category: PD, label: 'Daily limit for an app', icon: 'clock', action: 'usage.stats', access: ['usage', 'overlay', 'accessibility'], sideEffects: ['device'], fn: 'phone.app_limit',
    doc: 'Use after the trigger “App comes to the front”. While the app stays open this checks its total time today every few seconds. When the limit is reached it sends you Home and shows a message over everything. It stops by itself when you leave the app, and starting it again for the same app replaces the earlier watcher. If you open the app after the limit is already used up, it is blocked at once. Needs Usage access, Screen control and Display over other apps.',
    fields: [Object.assign(txt('package', 'App', 'com.facebook.katana', '', true), { pick: 'app' }), num('limit', 'Daily limit', 15, 1, 86400), sel('unit', 'in', [['minutes', 'minutes'], ['seconds', 'seconds (for testing)']], 'minutes'),
      txt('title', 'Message title', 'Time is up'), { k: 'message', label: 'Message', t: 'longtext', ph: 'You have reached your daily limit for this app.' }, sel('style', 'Look', [['full', 'Full screen'], ['card', 'Card in the middle']], 'full')],
    summary: (c) => 'Limit ' + trim(str(c.package), 18) + ' ' + (c.limit || 15) + (c.unit === 'seconds' ? ' s' : ' min') }, null);
  F.CONNECTORS['phone.app_limit'].run = async (c, io) => {
    const pkg = String(need(c.package, 'App')).trim(); const limitSec = Math.round(Number(c.limit || 15) * (c.unit === 'seconds' ? 1 : 60));
    if (!(limitSec >= 1)) throw new FlowError('D011', 'The limit must be at least 1.');
    const my = (limitGen[pkg] = (limitGen[pkg] || 0) + 1); const end = Date.now() + 3500000; let used = 0, misses = 0;
    while (Date.now() < end) {
      io.check();
      if (limitGen[pkg] !== my) return { result: 'replaced', usedSeconds: used, limitSeconds: limitSec };
      const cur = await io.device({ action: 'app.current' });
      if (cur.package !== pkg) { if (++misses >= 3) return { result: 'left', usedSeconds: used, limitSeconds: limitSec }; await io.sleep(700); continue; }
      misses = 0;
      const st = await io.device({ action: 'usage.stats', package: pkg, window: 'today' }); used = st.seconds || 0;
      if (used >= limitSec) {
        try { await io.device({ action: 'ui.global', to: 'home' }); } catch (e) { /* Screen control may be off: the message still shows */ }
        await io.device({ action: 'overlay.show', title: c.title === undefined ? 'Time is up' : String(c.title), message: String(c.message || 'You have reached your daily limit for this app.') + '\n\nUsed today: ' + (used >= 90 ? Math.round(used / 6) / 10 + ' min' : used + ' s') + ' (limit ' + (limitSec >= 90 ? Math.round(limitSec / 6) / 10 + ' min' : limitSec + ' s') + ')', buttons: 'OK', style: c.style === 'card' ? 'card' : 'full', wait: 'no' });
        return { result: 'blocked', usedSeconds: used, limitSeconds: limitSec };
      }
      await io.sleep(Math.min(4000, Math.max(1000, (limitSec - used) * 1000)));
    }
    return { result: 'stopped', usedSeconds: used, limitSeconds: limitSec };
  };

  /* ---------- Files (in Flow’s own folder) ---------- */
  const FL = 'Phone data';
  P({ type: 'phone.file_write', category: FL, label: 'Write a file', icon: 'file', action: 'file.write', fn: 'file.write', sideEffects: ['device'],
    doc: 'Writes text to a file. “Where” chooses Flow’s own folder, Downloads, Documents or any folder you pick, so other apps can open it. Names are relative to that folder; “..” is refused. To save a list or record as CSV, JSON, Markdown or PDF use “Save data as a file”.',
    fields: [txt('path', 'File name', 'notes/today.txt', 'Folders in the name are created for you.', true), { k: 'text', label: 'Text', t: 'longtext' }, sel('append', 'If it exists', [['', 'replace it'], ['true', 'add to the end']], '')].concat(F.FOLDER_FIELDS()), summary: (c) => 'Write ' + trim(str(c.path), 22) },
    (c) => Object.assign({}, c, { append: c.append === 'true' || c.append === true }));
  P({ type: 'phone.file_read', category: FL, label: 'Read a file', icon: 'file', action: 'file.read', sideEffects: [], fn: 'file.read',
    doc: 'Reads a text file (up to 2 MB) from Flow’s folder or a folder you pick, or a single file you pick. Gives text and length (or base64 and bytes when read as raw bytes). Use “Read data from text” to turn JSON or CSV into data.', fields: [Object.assign(txt('path', 'File name', 'notes/today.txt', 'Type a name, or tap Choose to pick any file on the phone.', true), { pick: 'file' }), sel('as', 'Read it as', [['text', 'text (up to 2 MB)'], ['base64', 'raw bytes as base64 (up to 20 MB), for zip, images and other binary files']], 'text')].concat(F.FOLDER_FIELDS()), summary: (c) => 'Read ' + trim(str(c.path), 22) });
  P({ type: 'phone.file_exists', category: FL, label: 'Does a file exist', icon: 'file', action: 'file.exists', sideEffects: [], fn: 'file.exists',
    doc: 'Gives exists and bytes.', fields: [Object.assign(txt('path', 'File name', '', '', true), { pick: 'file' })].concat(F.FOLDER_FIELDS()), summary: (c) => 'Exists? ' + trim(str(c.path), 22) });
  P({ type: 'phone.file_list', category: FL, label: 'List files', icon: 'file', action: 'file.list', sideEffects: [], fn: 'file.list',
    doc: 'Lists the files in Flow’s folder, Downloads, Documents or a folder you pick, or a folder inside it. Gives items, count and the folder.', fields: [txt('path', 'Sub-folder', '', 'Empty for the main folder.')].concat(F.FOLDER_FIELDS()), summary: (c) => 'List ' + trim(str(c.path) || 'Flow folder', 22) });
  P({ type: 'phone.file_delete', category: FL, label: 'Delete a file', icon: 'trash', action: 'file.delete', fn: 'file.delete', sideEffects: ['device', 'destructive'],
    doc: 'Deletes a file (or an empty folder) in Flow’s folder or a folder you pick.', fields: [Object.assign(txt('path', 'File name', '', '', true), { pick: 'file' })].concat(F.FOLDER_FIELDS()), summary: (c) => 'Delete ' + trim(str(c.path), 22) });
  P({ type: 'phone.file_download', category: FL, label: 'Download a file', icon: 'file', action: 'file.download', fn: 'file.download', sideEffects: ['network', 'device'],
    doc: 'Downloads an address to a file (up to 50 MB) in Flow’s folder, Downloads, Documents or a folder you pick. Private network addresses stay blocked unless you allow them in Settings.',
    fields: [txt('url', 'Address', 'https://example.com/photo.jpg', '', true), txt('path', 'Save as', 'photo.jpg', '', true)].concat(F.FOLDER_FIELDS()), summary: (c) => 'Download → ' + trim(str(c.path), 18) },
    null);
  P({ type: 'phone.wallpaper', category: DC, label: 'Set the wallpaper', icon: 'sun', action: 'wallpaper.set', fn: 'phone.wallpaper',
    doc: 'Sets the wallpaper from an image: pick one from your phone, or use one in Flow’s folder (use “Download a file” first for a picture from the internet).', fields: [Object.assign(txt('path', 'Image file', 'downloads/photo.jpg', 'Tap Choose to pick a picture from the phone.', true), { pick: 'image' }), sel('which', 'Set on', [['both', 'home and lock screen'], ['home', 'home screen'], ['lock', 'lock screen']])], summary: (c) => 'Wallpaper ' + trim(str(c.path), 18) });

  /* ---------- Media and sound ---------- */
  const MS = 'Media & sound';
  P({ type: 'phone.speak', category: MS, label: 'Speak text aloud', icon: 'volume', action: 'tts.speak', fn: 'phone.speak',
    doc: 'Reads text aloud with the phone’s own voice, and waits until it finishes. Needs a text-to-speech engine (every Android has one). Language such as en-US, fr-FR, ur-PK, depending on the voices installed.',
    fields: [{ k: 'text', label: 'Text', t: 'longtext', req: true }, txt('language', 'Language', 'en-US', 'Optional.'), num('rate', 'Speed', 1, 0.3, 3, '1 is normal.')], summary: (c) => 'Say “' + trim(str(c.text), 18) + '”' });
  P({ type: 'phone.sound', category: MS, label: 'Play a system sound', icon: 'bell', action: 'sound.play', fn: 'phone.sound',
    doc: 'Plays the phone’s own notification, ringtone or alarm sound for a few seconds.', fields: [sel('kind', 'Sound', [['notification', 'Notification'], ['ringtone', 'Ringtone'], ['alarm', 'Alarm']]), num('seconds', 'For (s)', 3, 1, 60)], summary: (c) => 'Play ' + (c.kind || 'notification') });
  P({ type: 'phone.beep', category: MS, label: 'Beep', icon: 'bell', action: 'sound.beep', fn: 'phone.beep',
    doc: 'Plays a short tone through the media speaker: a beep, a confirm sound, an alert or an error tone.', fields: [sel('tone', 'Tone', [['beep', 'Beep'], ['ack', 'Confirm'], ['alert', 'Alert'], ['error', 'Error']]), num('ms', 'Length (ms)', 400, 100, 3000), num('volume', 'Volume (%)', 80, 10, 100)], summary: (c) => 'Beep ' + (c.tone || 'beep') });
  P({ type: 'phone.audio', category: MS, label: 'Play an audio file', icon: 'volume', action: 'audio.play', fn: 'phone.play',
    doc: 'Plays an internet address (http or https) or a file from Flow’s folder, and waits until it ends.', fields: [txt('source', 'Address or file', 'https://example.com/chime.mp3', '', true), sel('wait', 'Wait until it ends', [['true', 'yes'], ['false', 'no']], 'true'), num('maxSeconds', 'Stop after (s)', 120, 1, 600)], summary: (c) => 'Play ' + trim(str(c.source), 22) },
    (c) => Object.assign({}, c, { wait: c.wait !== 'false' && c.wait !== false }));
  P({ type: 'phone.media_key', category: MS, label: 'Media button', icon: 'play', action: 'media.key', fn: 'phone.media',
    doc: 'Presses a media button for whatever player is active: play/pause, next, previous, stop, forward, rewind.', fields: [sel('key', 'Button', [['play_pause', 'Play / pause'], ['next', 'Next'], ['previous', 'Previous'], ['stop', 'Stop'], ['play', 'Play'], ['pause', 'Pause'], ['forward', 'Fast-forward'], ['rewind', 'Rewind']])], summary: (c) => 'Media: ' + (c.key || 'play_pause') });

  /* ---------- Apps and screens ---------- */
  const AP = 'Device control';
  P({ type: 'phone.app_open', category: AP, label: 'Open an app', icon: 'app', action: 'app.open', access: ['overlay'], fn: 'phone.open',
    doc: 'Opens an app by package name (find it with “List installed apps”). While Flow is not on screen, Android 10 and newer only allow this if “Display over other apps” is allowed for Flow.', fields: [txt('package', 'Package', 'com.whatsapp', '', true)], summary: (c) => 'Open ' + trim(str(c.package), 22) });
  P({ type: 'phone.app_stop', category: AP, label: 'Stop an app', icon: 'app', action: 'app.stop', fn: 'phone.stop_app',
    doc: 'Ends an app’s background processes. It is not a force-stop; the app may restart itself.', fields: [txt('package', 'Package', '', '', true)], summary: (c) => 'Stop ' + trim(str(c.package), 22) });
  P({ type: 'phone.app_uninstall', category: AP, label: 'Uninstall an app', icon: 'trash', action: 'app.uninstall', access: ['overlay'], fn: 'phone.uninstall', sideEffects: ['device', 'destructive'],
    doc: 'Opens Android’s uninstall confirmation. You still tap OK.', fields: [txt('package', 'Package', '', '', true)], summary: (c) => 'Uninstall ' + trim(str(c.package), 20) });
  P({ type: 'phone.app_store', category: AP, label: 'Open an app’s store page', icon: 'link', action: 'app.store', access: ['overlay'], fn: 'phone.store',
    doc: 'Opens the app’s page in the Play Store (or your default store).', fields: [txt('package', 'Package', '', '', true)], summary: (c) => 'Store: ' + trim(str(c.package), 22) });
  P({ type: 'phone.settings_open', category: AP, label: 'Open a settings page', icon: 'settings', action: 'settings.open', access: ['overlay'], fn: 'phone.settings',
    doc: 'Opens an Android settings page directly: Wi-Fi, Bluetooth, location, display, sound, battery, apps, accessibility, notification access, Do Not Disturb access, date and time, language, NFC, security, developer options, VPN, cast, hotspot, or one app’s details.',
    fields: [sel('page', 'Page', [['main', 'Settings'], ['wifi', 'Wi-Fi'], ['internet', 'Internet panel'], ['bluetooth', 'Bluetooth'], ['airplane', 'Airplane mode'], ['location', 'Location'], ['display', 'Display'], ['sound', 'Sound'], ['battery', 'Battery optimisation'], ['battery_saver', 'Battery saver'], ['apps', 'Apps'], ['storage', 'Storage'], ['accessibility', 'Accessibility'], ['notification_access', 'Notification access'], ['dnd_access', 'Do Not Disturb access'], ['date', 'Date and time'], ['language', 'Language'], ['nfc', 'NFC'], ['security', 'Security'], ['developer', 'Developer options'], ['vpn', 'VPN'], ['cast', 'Cast'], ['hotspot', 'Hotspot'], ['app_details', 'An app’s details']]), txt('package', 'App package', '', 'Only for “An app’s details”.')],
    summary: (c) => 'Settings: ' + (c.page || 'main') });
  P({ type: 'phone.maps', category: AP, label: 'Open maps', icon: 'map', action: 'maps.open', access: ['overlay'], fn: 'phone.maps',
    doc: 'Searches a place or starts navigation in your maps app.', fields: [txt('query', 'Place or address', 'Karachi Airport', '', true), sel('mode', 'Do', [['search', 'show it'], ['navigate', 'navigate there']])], summary: (c) => (c.mode === 'navigate' ? 'Navigate to ' : 'Map: ') + trim(str(c.query), 18) });
  P({ type: 'phone.intent', category: AP, label: 'Send an Android intent', icon: 'code', action: 'intent.send', access: ['overlay'], fn: 'phone.send_intent', requires: ['android.intent'],
    doc: 'The universal key: sends any Android intent, so you can start almost any app screen or tell another app (Tasker, Spotify, a banking app’s widget) to do something. Give the action, and optionally data (a link), an app package, a component, a MIME type and extras. Extra names can end in :int, :long, :bool or :double to set the type. Only build this from sources you trust.',
    fields: [txt('intentAction', 'Action', 'android.intent.action.VIEW', '', true), txt('data', 'Data', 'https://example.com'), txt('package', 'App package'), txt('component', 'Component', 'com.example/.MainActivity'), txt('mime', 'MIME type'), sel('kind', 'Send as', [['activity', 'open a screen'], ['broadcast', 'broadcast'], ['service', 'start a service']]), { k: 'extras', label: 'Extras', t: 'kv', help: 'Name and value pairs.' }],
    summary: (c) => trim(str(c.intentAction).replace(/^.*\./, ''), 26) }, (c) => Object.assign({}, c, { extras: c.extras && typeof c.extras === 'object' ? c.extras : {} }));

  /* ---------- Screen control (accessibility service) ---------- */
  const SC = 'Screen control';
  const SCN = 'Needs “Screen control” switched on in Settings → Connections and access (Android’s Accessibility service). ';
  P({ type: 'phone.ui_global', category: SC, label: 'Press Home, Back, Recents…', icon: 'touch', action: 'ui.global', access: ['accessibility'], fn: 'screen.press',
    doc: 'Does what the system buttons do: Back, Home, Recents, open the notification shade or quick settings, the power menu, lock the screen (Android 9+), take a screenshot (Android 9+).' + ' ' + SCN.trim(),
    fields: [sel('to', 'Press', [['back', 'Back'], ['home', 'Home'], ['recents', 'Recent apps'], ['notifications', 'Notification shade'], ['quick_settings', 'Quick settings'], ['power_menu', 'Power menu'], ['lock', 'Lock the screen'], ['screenshot', 'Take a screenshot']])], summary: (c) => 'Press ' + (c.to || 'back') });
  P({ type: 'phone.ui_click', category: SC, label: 'Tap a button on screen', icon: 'touch', action: 'ui.click', access: ['accessibility'], fn: 'screen.tap',
    doc: 'Finds a button or label by its words (or its view id) on the current screen and taps it. Waits up to the time you set for it to appear. Use “Read the screen” first to see the exact words.' + ' ' + SCN.trim(),
    fields: [txt('text', 'Text on it', 'Send', 'Or its content description.'), txt('id', 'Or view id', 'com.whatsapp:id/send'), sel('exact', 'Match', [['', 'contains the words'], ['true', 'exactly the words']], ''), sel('long', 'Tap', [['', 'normal'], ['true', 'long press']], ''), num('timeoutSeconds', 'Wait up to (s)', 5, 0, 60)],
    summary: (c) => 'Tap “' + trim(str(c.text || c.id), 18) + '”' }, (c) => Object.assign({}, c, { exact: c.exact === 'true' || c.exact === true, long: c.long === 'true' || c.long === true }));
  P({ type: 'phone.ui_type', category: SC, label: 'Type into a text box', icon: 'touch', action: 'ui.type', access: ['accessibility'], fn: 'screen.type',
    doc: 'Puts text into the focused text box (or a box you name by its hint text or id). Many apps need a tap on the box first.' + ' ' + SCN.trim(),
    fields: [{ k: 'value', label: 'Text to type', t: 'longtext', req: true }, txt('text', 'Box hint text', 'Message', 'Optional. Empty uses the focused box.'), txt('id', 'Or view id'), sel('append', 'Typing', [['', 'replaces what is there'], ['true', 'adds to the end']], ''), num('timeoutSeconds', 'Wait up to (s)', 5, 0, 60)],
    summary: (c) => 'Type “' + trim(str(c.value), 16) + '”' }, (c) => Object.assign({}, c, { append: c.append === 'true' || c.append === true }));
  P({ type: 'phone.ui_scroll', category: SC, label: 'Scroll the screen', icon: 'touch', action: 'ui.scroll', access: ['accessibility'], fn: 'screen.scroll',
    doc: 'Scrolls the first scrollable list on screen.' + ' ' + SCN.trim(), fields: [sel('direction', 'Direction', [['down', 'down'], ['up', 'up']])], summary: (c) => 'Scroll ' + (c.direction || 'down') });
  P({ type: 'phone.ui_read', category: SC, label: 'Read the screen', icon: 'search', action: 'ui.read', access: ['accessibility'], sideEffects: [], fn: 'screen.read',
    doc: 'Reads all visible text on the screen: package (which app), items, count and text. Use it to wait for a message, scrape a page or learn the exact words to tap. Some apps (banking, secure screens) hide their content.' + ' ' + SCN.trim(), fields: [], summary: () => 'Visible text' });
  P({ type: 'phone.ui_wait', category: SC, label: 'Wait for text on screen', icon: 'clock', action: 'ui.wait', access: ['accessibility'], sideEffects: [], fn: 'screen.wait',
    doc: 'Waits until some words appear on screen. Gives found (true or false) instead of failing, so you can branch on it.' + ' ' + SCN.trim(), fields: [txt('text', 'Text', 'Delivered', '', true), num('timeoutSeconds', 'Wait up to (s)', 15, 1, 60)], summary: (c) => 'Wait for “' + trim(str(c.text), 16) + '”' });
  const KEYS = { home: 3, back: 4, call: 5, endcall: 6, power: 26, camera: 27, menu: 82, search: 84, enter: 66, delete: 67, tab: 61, volume_up: 24, volume_down: 25, mute: 164, play_pause: 85, brightness_up: 221, brightness_down: 220, recents: 187, wakeup: 224, sleep: 223, screenshot: 120 };
  F.PHONE_KEYS = KEYS;
  const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
  P({ type: 'phone.input', category: SC, label: 'Tap, swipe or press a key (root)', icon: 'touch', action: 'ping', fn: 'screen.input', requires: ['android.shell'], sideEffects: ['device'],
    doc: 'Taps at exact screen positions, swipes, types text or presses any key. Needs a rooted phone (Android only lets root inject touches). Without root use “Tap a button on screen”.',
    fields: [sel('what', 'Do', [['tap', 'tap at a position'], ['swipe', 'swipe'], ['key', 'press a key'], ['text', 'type text']]), num('x', 'X', 540, 0, 10000), num('y', 'Y', 1200, 0, 10000), num('x2', 'To X', 540, 0, 10000, 'Swipe only.'), num('y2', 'To Y', 400, 0, 10000, 'Swipe only.'), num('ms', 'Swipe time (ms)', 300, 50, 5000), sel('key', 'Key', Object.keys(KEYS).map((k) => [k, k.replace(/_/g, ' ')])), txt('value', 'Text', 'hello', 'For “type text”.')],
    summary: (c) => ({ tap: 'Tap ' + c.x + ',' + c.y, swipe: 'Swipe', key: 'Key ' + (c.key || ''), text: 'Type text' }[c.what] || 'Input') }, null);
  // phone.input is special: it builds a root `input` command instead of calling Device.
  F.CONNECTORS['phone.input'].run = async (c, io) => {
    const n = (v) => Math.round(Number(v) || 0); let cmd;
    if (c.what === 'swipe') cmd = 'input swipe ' + n(c.x) + ' ' + n(c.y) + ' ' + n(c.x2) + ' ' + n(c.y2) + ' ' + (n(c.ms) || 300);
    else if (c.what === 'key') { const k = KEYS[c.key]; if (!k) throw new FlowError('D011', 'Pick a key.'); cmd = 'input keyevent ' + k; }
    else if (c.what === 'text') cmd = 'input text ' + q(need(c.value, 'Text').replace(/ /g, '%s'));
    else cmd = 'input tap ' + n(c.x) + ' ' + n(c.y);
    const r = await io.shell({ command: cmd, as: 'root', timeoutMs: 15000 });
    if (r.code !== 0) throw new FlowError('S011', 'The input command failed: ' + trim(String(r.stderr || r.stdout || '').trim(), 160), null, 'This step needs a rooted phone.');
    return { ok: true, command: cmd };
  };

  /* ---------- Camera, microphone and Shizuku ---------- */
  const stamp = () => { const d = new Date(), p2 = (n) => String(n).padStart(2, '0'); return d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()); };
  const BG = ' To work with the screen off, allow “Display over other apps” for Flow and keep the Flow notification on; Android blocks the camera and microphone for apps it considers idle.';
  P({ type: 'phone.camera_photo', category: MS, label: 'Take a photo', icon: 'camera', action: 'camera.photo', access: ['camera', 'overlay'], sideEffects: ['device'], fn: 'phone.photo', saveRequired: false,
    doc: 'Takes one picture with the front or back camera without opening any screen, and saves it as a .jpg in Flow’s folder, Downloads, Documents, Pictures or a folder you choose. The result has path, name, width and height.' + BG,
    fields: [sel('camera', 'Camera', [['back', 'Back camera'], ['front', 'Front (selfie) camera']]), sel('flash', 'Flash', [['off', 'Off'], ['auto', 'Auto'], ['on', 'On']]),
      sel('maxSize', 'Picture size', [['1280', 'Small (1280 px)'], ['1920', 'Medium (1920 px)'], ['2560', 'Large (2560 px)'], ['0', 'Largest the camera gives']], '2560'),
      txt('path', 'File name', 'photo-{{time}}.jpg', 'Leave empty for photo-DATE-TIME.jpg. “{{time}}” becomes the date and time.'),
      sel('exists', 'If the name is taken', [['number', 'add a number'], ['replace', 'replace the old file']], 'number')].concat(F.FOLDER_FIELDS()),
    summary: (c) => (c.camera === 'front' ? 'Front' : 'Back') + ' camera' },
    (c) => { const o = Object.assign({}, c); o.maxSize = Number(c.maxSize) || 0; o.path = String(c.path || 'photo-{{time}}.jpg').replace(/\{\{\s*time\s*\}\}/g, stamp()); if (!/\.[a-z0-9]+$/i.test(o.path)) o.path += '.jpg'; return o; });
  P({ type: 'phone.mic_record', category: MS, label: 'Record audio', icon: 'mic', action: 'mic.record', access: ['mic', 'overlay'], sideEffects: ['device'], fn: 'phone.record',
    doc: 'Records the microphone for a number of seconds and saves an .m4a file. Raise “Maximum run time” in the workflow settings if you record longer than the limit.' + BG,
    fields: [num('seconds', 'Record for (seconds)', 10, 1, 3600), sel('quality', 'Quality', [['standard', 'Standard (small file)'], ['high', 'High']]),
      txt('path', 'File name', 'recording-{{time}}.m4a', 'Leave empty for recording-DATE-TIME.m4a.'),
      sel('exists', 'If the name is taken', [['number', 'add a number'], ['replace', 'replace the old file']], 'number')].concat(F.FOLDER_FIELDS()),
    summary: (c) => 'Record ' + (c.seconds || 10) + ' s' },
    (c) => { const o = Object.assign({}, c); o.seconds = Number(c.seconds) || 10; o.path = String(c.path || 'recording-{{time}}.m4a').replace(/\{\{\s*time\s*\}\}/g, stamp()); if (!/\.[a-z0-9]+$/i.test(o.path)) o.path += '.m4a'; return o; });
  P({ type: 'phone.shizuku_grant', category: AP, label: 'Grant a permission (Shizuku)', icon: 'key', action: 'shizuku.setup', access: ['shizuku'], sideEffects: ['device'], fn: 'phone.grant',
    doc: 'Uses Shizuku to give an app a permission or an app-operation setting that Android normally asks you for on a settings page, for good (until the app is removed). Set up Shizuku first in Settings → Shizuku.',
    fields: [txt('package', 'App', 'com.example.app', 'Choose the app from the list.', true), sel('kind', 'Change', [['permission', 'a permission (pm grant)'], ['appop', 'an app operation (appops)']]),
      txt('name', 'Name', 'READ_LOGS  or  RUN_ANY_IN_BACKGROUND', 'A permission such as CAMERA or android.permission.READ_LOGS, or an operation such as RUN_ANY_IN_BACKGROUND.', true),
      sel('mode', 'Operation mode', [['allow', 'allow'], ['ignore', 'ignore'], ['deny', 'deny'], ['default', 'back to default']], 'allow')],
    summary: (c) => trim(str(c.name), 20) + ' → ' + trim(str(c.package), 18) },
    (c) => { const o = { package: c.package }; if (c.kind === 'appop') { o.appop = String(c.name || '').trim().toUpperCase(); o.mode = c.mode || 'allow'; } else o.permission = String(c.name || '').trim(); return o; });

  /* Steps that open a screen are blocked by Android 10+ while Flow is in the background, unless "Display over other apps" is allowed. */
  for (const t of ['whatsapp.open', 'sms.compose', 'email.compose', 'phone.dial', 'android.open_url']) { const m = F.MANIFESTS[t]; if (m && !(m.requires || []).includes(ACC('overlay'))) m.requires = (m.requires || []).concat(ACC('overlay')); }

  /* Argument fix-ups that need more than a straight copy. */
  const wrap = (type, fn) => { const o = F.CONNECTORS[type].run; F.CONNECTORS[type].run = (c, io) => o(fn(c), io); };
  wrap('phone.calendar_add', (c) => { const o = Object.assign({}, c, { start: iso(c.start, 'Starts') }); if (!(c.remind === 'true' || c.remind === true)) o.reminderMinutes = -1; delete o.remind; return o; });
  wrap('phone.location', (c) => Object.assign({}, c, { address: c.address === 'true' || c.address === true }));
  wrap('phone.file_download', (c) => Object.assign({}, c, { allowPrivate: false }));
  wrap('phone.notif_dismiss', (c) => Object.assign({}, c, { all: c.all === 'true' || c.all === true }));

  /* every field that asks for an app gets the app picker, so nobody has to know a package name */
  for (const m of Object.values(F.MANIFESTS)) for (const f of m.fields || []) {
    if (f.t !== 'text' || f.pick) continue;
    if (f.k === 'package' || f.k === 'pkg' || (f.k === 'app' && m.category === 'Triggers')) f.pick = 'app';
  }
})();
