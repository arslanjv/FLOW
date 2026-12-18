// Records the guide clips from the real app. Usage: node tools/record-guide.js <outdir> [scene ...]
const { Scene } = require('./rec-lib');
const fs = require('fs'), path = require('path');
const out = process.argv[2]; const want = process.argv.slice(3);
fs.mkdirSync(out, { recursive: true });
const close = (S) => S.tap('.sheet.on header .iconbtn', { after: 550 });
const back = (S) => S.tap('button[aria-label=Back]', { after: 700 });
const node = (S, t, o) => S.tap('.node:has-text("' + t + '")', o);
async function replaceIn(S, sel, find, repl, o = {}) { // select `find` inside a field, then type `repl` over it
  const el = await S.p.waitForSelector(sel); await S.tap(el, { after: 250 });
  await S.p.evaluate(([s, f]) => { const e = document.querySelector(s); e.focus(); const i = e.value.indexOf(f); if (i >= 0) e.setSelectionRange(i, i + f.length); }, [sel, find]);
  await S.wait(300); for (const ch of repl) { await S.p.keyboard.type(ch); await S.wait(o.delay || 90); } await S.wait(o.after || 700);
}
const SCENES = {};

SCENES['first-flow'] = async (S) => {
  S.cue('Open Flow and tap New. A workflow is a trigger followed by steps that run in order.');
  await S.wait(1400); await S.tap('text=Create your first workflow');
  S.cue('Pick a starting point. “Low battery alert” reads the battery and notifies you when it is low.', 'start');
  await S.wait(1800); await S.tap('.pal:has-text("Low battery alert")', { after: 1500 });
  S.cue('This is the canvas. Each card is one step, and data flows down the lines between them.', 'canvas');
  await S.wait(2600);
  S.cue('Tap a step to open its settings. This one reads the battery.', 'read');
  await node(S, 'Read battery', { after: 1500 }); await S.wait(1600);
  S.cue('“Save result as” is the variable name. Later steps read it, for example battery.level.', 'saveas');
  await S.wait(2600); await close(S);
  S.cue('The If / else step chooses a branch. Its condition is an expression that must be true or false.', 'if');
  await node(S, 'If / else', { after: 1500 }); await S.wait(1800);
  S.cue('Change 30 to 50: now it notifies below 50 percent. Edits save as you type.', 'cond');
  await replaceIn(S, '.sheet.on input.code, .sheet.on textarea', '30', '50'); await S.wait(1200); await close(S);
  S.cue('Tap the play button to test the workflow right now.', 'run');
  await S.tap('button[aria-label="Test run"]', { after: 1800 }); await S.wait(1500);
  S.cue('Done. Each step shows what it did. The notification was sent because the battery is under 50.', 'result');
  await S.wait(3200);
};

SCENES['triggers'] = async (S) => {
  S.cue('Triggers start a workflow. First, a cron schedule. Start from the weekday digest.', 'cron');
  await S.wait(1200); await S.tap('text=Create your first workflow'); await S.wait(1200);
  await S.tap('.pal:has-text("Weekday morning digest")', { after: 1400 });
  await node(S, 'Cron', { after: 1500 }).catch(() => S.tap('.node >> nth=0', { after: 1500 })); await S.wait(1500);
  S.cue('Presets fill the schedule for you. Tap Every 5 min.', 'presets');
  await S.tap('.sheet.on .chip:has-text("Every 5 min")', { after: 1500 }); await S.wait(1200);
  S.cue('Underneath, Flow says it in plain words and lists the next runs, in your phone’s time zone.', 'preview');
  await S.wait(2800);
  S.cue('Or write your own. Five parts: minute, hour, day, month, weekday. Here: 9:00 on weekdays.', 'custom');
  await replaceIn(S, '.sheet.on input.code', '*/5 * * * *', '0 9 * * 1-5', { delay: 120, after: 1800 });
  S.cue('A mistake is explained right away: minutes only go up to 59.', 'error');
  await replaceIn(S, '.sheet.on input.code', '0 9 * * 1-5', '75 9 * * 1-5', { delay: 120, after: 2600 });
  await replaceIn(S, '.sheet.on input.code', '75 9 * * 1-5', '30 7 * * 1-5', { delay: 120, after: 1500 });
  S.cue('If the phone was off at the scheduled time, choose “run once when back” to catch up.', 'catchup');
  await S.tap('.sheet.on button:has-text("run once when back")', { after: 1800 }); await S.wait(1500); await close(S); await back(S);
  S.cue('A battery trigger fires when the level crosses a limit, even with the screen off.', 'battery');
  await S.tap('.topbar .btn.primary', { after: 1200 }); await S.tap('.pal:has-text("Warn when battery drops")', { after: 1400 });
  await S.tap('.node >> nth=0', { after: 1500 }); await S.wait(3000); await close(S); await back(S);
  S.cue('And a time of day trigger: pick the time and the days of the week.', 'time');
  await S.tap('.topbar .btn.primary', { after: 1200 }); await S.tap('.pal:has-text("Weekday reminder")', { after: 1400 });
  await S.wait(1200); await S.tap('.node:has-text("At a time of day")', { after: 1600 }); await S.tap('.sheet.on :text("Weekends")', { after: 1600 }); await S.wait(1600);
};

SCENES['messaging-ai'] = async (S) => {
  S.cue('Messaging nodes call a service for you. Start from “Telegram AI assistant”.', 'start');
  await S.wait(1200); await S.tap('text=Create your first workflow'); await S.wait(1200);
  await S.tap('.pal:has-text("Telegram AI assistant")', { after: 1500 }); await S.wait(1800);
  S.cue('The trigger waits for messages sent to your bot. The bot token is a secret, so you only pick its name.', 'trigger');
  await S.tap('.node >> nth=0', { after: 1600 }); await S.wait(2600);
  S.cue('Secrets live in the Android keystore and never show in logs or exports. Tap a chip to use one.', 'secret');
  await S.tap('.sheet.on .chip:has-text("api_token")', { after: 1500 }); await S.wait(1800);
  S.cue('No secret yet? Tap New secret, give it a name and paste the value once.', 'newsecret');
  await S.tap('.sheet.on .chip:has-text("New secret")', { after: 1300 }); await S.wait(1800);
  await S.type('input[placeholder="api_token"]', 'my_bot', { delay: 70 });
  await S.type('input[placeholder="Value"]', '123456:ABC-example-token', { delay: 30 });
  await S.tap('.sheet.on .btn.primary:has-text("Save")', { after: 1200 }); await S.wait(1200); await close(S);
  S.cue('The next step asks an AI. Pick the provider and a model name, write the prompt, and optionally add instructions.', 'ai');
  await S.tap('.node:has-text("ask")', { after: 1600 }); await S.wait(3800);
  S.cue('Instructions set the AI’s role and tone. “Max reply tokens” caps how long the answer can be.', 'ai-params');
  await S.wait(3200); await close(S);
  S.cue('The last step replies to the same chat by using the AI’s text.', 'reply');
  await S.tap('.node:has-text("Send Telegram")', { after: 1500 }); await S.wait(3600);
};

SCENES['ai-local'] = async (S) => {
  S.cue('You can run your own model file on the phone: free, private and offline. Open Settings.', 'start');
  await S.wait(1200); await S.tap('nav [data-tab=settings]', { after: 900 });
  await S.p.evaluate(() => { const l = [...document.querySelectorAll('.section-label')].find((e) => /Local models/.test(e.textContent)); l && l.scrollIntoView({ block: 'start' }); }); await S.wait(900);
  S.cue('Tap Import and choose a .gguf file. This demo file is tiny, so its answers are nonsense; a real model answers properly.', 'import');
  const [fc] = await Promise.all([S.p.waitForEvent('filechooser'), S.tap('button.item:has-text("Import a model file")', { after: 300 })]);
  await fc.setFiles(path.join(__dirname, '../tests/fixtures/tiny-chat.gguf')); await S.wait(1500);
  S.cue('Flow reads the file’s header and tells you what it is: here, a chat model.', 'detect');
  await S.wait(3200);
  S.cue('Give it a short name. Workflows use this name.', 'name');
  await S.tap('.sheet.on .btn.primary:has-text("Import")', { after: 1800 }); await S.wait(1500);
  S.cue('Tap play to try it. The first run loads the model, which takes a moment on a phone.', 'try');
  await S.tap('button[aria-label="Try tiny-test"]', { after: 1200 }); await S.tap('.sheet.on .btn.primary:has-text("Run")', { after: 600 });
  await S.p.waitForFunction(() => /tokens in/.test(document.querySelector('.sheet.on').textContent), null, { timeout: 60000 }); await S.wait(2600); await close(S);
  S.cue('Image generation, embedding and speech files are recognised too, but are refused with a reason.', 'refuse');
  const [fc2] = await Promise.all([S.p.waitForEvent('filechooser'), S.tap('button.item:has-text("Import a model file")', { after: 300 })]);
  await fc2.setFiles(path.join(__dirname, '../tests/fixtures/flux.gguf')); await S.wait(3800); await close(S);
  S.cue('Now use it in a workflow. Create one, then add the “AI (on this phone)” step.', 'node');
  await S.tap('nav [data-tab=workflows]', { after: 700 }); await S.tap('text=Create your first workflow', { after: 900 });
  await S.tap('.pal:has-text("Blank workflow")', { after: 1500 });
  await S.tap('text=Add step', { after: 900 }); await S.tap('.sheet.on .chip:has-text("AI")', { after: 700 });
  await S.tap('.sheet.on .pal:has-text("AI (on this phone)")', { after: 1500 }); await S.wait(1500);
  S.cue('Tap the model chip, write a system prompt and a prompt, and limit the reply length.', 'config');
  await S.tap('.sheet.on .chip:has-text("tiny-test")', { after: 800 });
  await S.type('.sheet.on textarea >> nth=0', 'You are a short, friendly assistant.', { delay: 35 });
  await S.type('.sheet.on textarea >> nth=1', 'Say hello to the user.', { delay: 35 }); await S.wait(1200);
  S.cue('“Max reply tokens” caps the length: smaller is faster. “Give up after” stops runaway runs.', 'limits');
  await S.p.evaluate(() => document.querySelector('.sheet.on .body, .sheet.on').scrollBy({ top: 500, behavior: 'smooth' })); await S.wait(3200);
};

SCENES['flowscript'] = async (S) => {
  S.cue('Every workflow is also a short script. Open the battery alert and tap Code.', 'start');
  await S.wait(1200); await S.tap('text=Create your first workflow', { after: 900 });
  await S.tap('.pal:has-text("Low battery alert")', { after: 1400 });
  await S.tap('[data-tab=code]', { after: 1200 }); await S.wait(2200);
  S.cue('Same workflow, as text. It reads top to bottom: a trigger, then one line per step.', 'read');
  await S.wait(3200);
  S.cue('Change the 30 to 40. The status bar says “Ready to apply”.', 'edit');
  await replaceIn(S, 'textarea[aria-label="FlowScript source code"]', '30', '40'); await S.wait(1200);
  S.cue('Apply, and the canvas is rebuilt from your text.', 'apply');
  await S.tap('.codebar .btn:has-text("Apply")', { after: 1500 }); await S.wait(1500);
  S.cue('Now break it on purpose: a typo in phone.battery.level.', 'error');
  await replaceIn(S, 'textarea[aria-label="FlowScript source code"]', 'phone.battery.level', 'phone.battery.levl', { delay: 60, after: 1000 });
  await S.wait(2500);
  S.cue('Errors show the line, say what is wrong, and block Apply until fixed. Your workflow is safe.', 'fix');
  await S.wait(3000);
  await replaceIn(S, 'textarea[aria-label="FlowScript source code"]', 'phone.battery.levl', 'phone.battery.level', { delay: 60, after: 1000 });
  S.cue('Add a step by typing. Tap the key row to insert symbols; suggestions complete names.', 'keys');
  await S.wait(3000);
  S.cue('Format tidies the script. Apply, then go back to Canvas to see your change as cards.', 'format');
  await S.tap('.codebar .btn:has-text("Format")', { after: 1200 }); await S.tap('.codebar .btn:has-text("Apply")', { after: 1200 });
  await S.tap('[data-tab=canvas]', { after: 1500 }); await S.wait(2400);
};

SCENES['data-logic'] = async (S) => {
  S.cue('Workflows can remember things between runs. Start from “Count runs”.', 'start');
  await S.wait(1200); await S.tap('text=Create your first workflow', { after: 900 });
  await S.tap('.pal:has-text("Count runs")', { after: 1500 }); await S.wait(2200);
  S.cue('Recall reads a saved value by key. The second value is the default when nothing is saved yet.', 'recall');
  await S.tap('.node:has-text("Recall")', { after: 1500 }); await S.wait(3400); await close(S);
  S.cue('Remember writes a value under a key. Each workflow has its own store.', 'remember');
  await S.tap('.node:has-text("Remember")', { after: 1500 }); await S.wait(3200); await close(S);
  S.cue('Run it three times and watch the counter climb.', 'run');
  for (let i = 0; i < 3; i++) { await S.tap('button[aria-label="Test run"]', { after: 2200 }); await S.p.evaluate(() => { const t = document.querySelector('.toast'); t && t.remove(); }); }
  await S.tap('[data-tab=outline]', { after: 1200 }); await S.wait(2400);
};

SCENES['free-messaging'] = async (S) => {
  S.cue('No account and no key: these steps open WhatsApp, SMS or email with your message already typed.', 'start');
  await S.wait(1200); await S.tap('text=Create your first workflow', { after: 900 });
  await S.tap('.pal:has-text("Blank workflow")', { after: 1500 });
  await S.tap('text=Add step', { after: 900 }); await S.tap('.sheet.on .chip:has-text("Messaging")', { after: 800 });
  S.cue('“WhatsApp chat (free)” uses a wa.me link. You tap Send yourself, so it costs nothing.', 'wa');
  await S.tap('.sheet.on .pal:has-text("WhatsApp chat (free)")', { after: 1600 }); await S.wait(1200);
  await S.type('.sheet.on input >> nth=0', '923001234567', { delay: 60 });
  await S.type('.sheet.on textarea >> nth=0', 'Backup finished', { delay: 50 }); await S.wait(800);
  S.cue('Number in international format: country code first, digits only.', 'number');
  await S.wait(2600); await close(S);
  S.cue('Test run: Android opens WhatsApp with the chat ready. (Here the phone is simulated, so we only see the run result.)', 'run');
  await S.tap('button[aria-label="Test run"]', { after: 2200 }); await S.wait(2400);
};

SCENES['permissions'] = async (S) => {
  S.cue('Permissions are handled inside Flow. Open Settings.', 'start');
  await S.wait(1200); await S.tap('nav [data-tab=settings]', { after: 900 });
  S.cue('Notifications are off, so the row says Allow.', 'off');
  await S.p.evaluate(() => { const l = [...document.querySelectorAll('.section-label')].find((e) => /Permissions/.test(e.textContent)); l && l.scrollIntoView({ block: 'start' }); }); await S.wait(2400);
  S.cue('Tap Allow. Flow opens exactly the right Android page for you.', 'allow');
  await S.tap('.item:has-text("Notifications") .btn:has-text("Allow")', { after: 600 });
  S.cue('You switch it on there and come back. Flow notices by itself.', 'return');
  await S.wait(2600);
  S.cue('The row now says Allowed. No second trip, no stale button.', 'done');
  await S.wait(3200);
};

const PERM = `
Object.assign(window.__mock, { perm: { notifications: false, notifPromptable: false, notifAppEnabled: false, notifChannelBlocked: false, batteryUnrestricted: false, wakeLock: false, keepAlive: false } });
FlowBridge.permissions = () => JSON.stringify(Object.assign({ ok: true, sdk: 34 }, __mock.perm));
FlowBridge.notificationsEnabled = () => JSON.stringify({ ok: true, enabled: __mock.perm.notifications });
FlowBridge.openNotificationSettings = () => { setTimeout(() => { __mock.perm.notifications = true; __mock.perm.notifAppEnabled = true; window.__flowResume && window.__flowResume(); }, 1800); return '{"ok":true}'; };
`;
module.exports = { SCENES };
(async () => {
  for (const [name, fn] of Object.entries(SCENES)) {
    if (want.length && !want.includes(name)) continue;
    const S = await new Scene(name, out, { mock: name === 'permissions' ? PERM : '' }).start();
    try { await fn(S); } catch (e) { console.log('SCENE ERROR', name, e.message.split('\n')[0]); }
    const r = await S.finish(); console.log(name, JSON.stringify(r));
  }
})();
