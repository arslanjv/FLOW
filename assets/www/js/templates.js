/* Starter workflows shown in New workflow, grouped. Hand-written ones first; the usage examples for every other step are added below. */
(function () {
  'use strict';
  const F = globalThis.Flow;
  const TEMPLATES = [

    { id: 'battery', group: 'Phone & device', title: 'Low battery alert', desc: 'Read the battery; notify below 30%.', icon: 'battery', src: `workflow "Low battery alert" {
    when manual
    set battery = phone.battery.level
    if battery < 30 {
        notify {
            title: "Low battery"
            message: "Battery is at " + str(battery) + "%"
        }
    } else {
        log "Battery level is okay: " + str(battery) + "%"
    }
}
` },
    { id: 'battery-trigger', group: 'Phone & device', title: 'Warn when battery drops', desc: 'Runs by itself when the level falls below 20%.', icon: 'battery', src: `workflow "Battery dropped" {
    when battery.level < 20
    notify {
        title: "Battery below 20%"
        message: "Level is " + str(trigger.level) + "%. Time to charge."
    }
}
` },
    { id: 'data-orders', group: 'Data & files', title: 'Join and reshape lists', desc: 'Combine two lists by a shared field, split nested items out, and rename fields.', icon: 'list', src: `workflow "Join and reshape" {
    when manual
    set people = [{ id: 1, first_name: "Ann" }, { id: 2, first_name: "Bob" }]
    set orders = [{ uid: 1, items: [{ sku: "pen" }, { sku: "ink" }] }, { uid: 2, items: [{ sku: "pad" }] }]
    set joined = data.merge(list: people, other: orders, mode: "key", keyA: "id", keyB: "uid")
    set lines = data.split_out(list: joined, field: "items", include: "yes")
    set tidy = data.rename(list: lines, map: { first_name: "name" })
    log json.stringify(tidy)
    set before = [{ id: 1, price: 5 }, { id: 2, price: 7 }]
    set after = [{ id: 1, price: 6 }, { id: 3, price: 9 }]
    set diff = data.compare(list: before, other: after, key: "id")
    log "new: " + str(len(diff.added)) + ", gone: " + str(len(diff.removed)) + ", changed: " + str(len(diff.changed))
}` },
    { id: 'web-scrape', group: 'Web & APIs', title: 'Read headlines from a web page', desc: 'Downloads a page and picks parts of it with a CSS selector.', icon: 'globe', src: `workflow "Read headlines" {
    when manual
    set page = http.get("https://example.com", timeout: 15)
    set titles = data.html_extract(html: page.body, selector: "h1, h2")
    set links = data.html_extract(html: page.body, selector: "a", get: "attr", attr: "href")
    log "Found " + str(len(titles)) + " headings and " + str(len(links)) + " links"
}` },
    { id: 'zip-backup', group: 'Files', title: 'Zip a note and save it', desc: 'Makes a zip from some text, saves it in Downloads, and opens it again to check.', icon: 'file', src: `workflow "Zip a note" {
    when manual
    set z = data.compress(data: [{ name: "note.txt", text: "Remember the milk" }], format: "zip")
    file.save_bytes(base64: z.base64, name: "note.zip", where: "downloads")
    set back = data.decompress(data: z.base64)
    log "Zip holds " + str(back.count) + " file: " + back.files[0].name
    set enc = data.base64(data: "Remember the milk", mode: "encode")
    set page = data.parse(text: "<table><tr><th>Item</th></tr><tr><td>Milk</td></tr></table>", as: "htmltable")
    log "base64: " + enc.text + ", table rows: " + str(page.count)
}` },
    { id: 'site-status', group: 'Web & APIs', title: 'Website: react to the answer', desc: 'Checks a site and handles each kind of answer differently (switch).', icon: 'globe', src: `workflow "Website status" {
    when manual
    set r = http.get("https://example.com", timeout: 10)
    switch r.status {
        case 200 {
            toast "Site is fine"
        }
        case >= 500 {
            notify "Server error: " + str(r.status)
        }
        case 404 {
            notify "Page not found"
        }
        default {
            log "Unexpected answer: " + str(r.status)
        }
    }
}` },
    { id: 'site', group: 'Web & APIs', title: 'Website check', desc: 'Every 30 minutes; notify if a site is not answering.', icon: 'globe', src: `workflow "Website check" {
    every 30 minutes
    try {
        set r = http.get("https://example.com", timeout: 10, retries: 1)
        if r.status != 200 {
            notify "example.com answered " + str(r.status)
        }
    } catch error {
        notify {
            title: "Website unreachable"
            message: error.message
        }
    }
}
` },
    { id: 'gmail-unread', group: 'Web & APIs', title: 'Unread Gmail count (sign-in)', desc: 'Uses a Google sign-in from Settings → Sign-in connections named "google" (Gmail allowed).', icon: 'mail', src: `workflow "Unread Gmail count" {
    when manual

    set r = http.get("https://gmail.googleapis.com/gmail/v1/users/me/labels/UNREAD", auth: "bearer", token: oauth("google"), failOnError: "yes")
    notify {
        title: "Gmail"
        message: "Unread: " + str(r.json.messagesUnread)
    }
}
` },
    { id: 'gmail-digest', group: 'Web & APIs', title: 'Unread mail digest (Gmail)', desc: 'Lists unread mail from the last day and notifies the newest subject. Needs a Google sign-in named "google" with Gmail allowed.', icon: 'mail', src: `workflow "Unread mail digest" {
    when manual

    set found = gmail.list(signin: "google", query: "is:unread newer_than:1d", limit: 5)
    if found.count > 0 {
        set mail = gmail.read(signin: "google", id: found.messages[0].id)
        notify {
            title: "Unread: " + str(found.count)
            message: mail.subject + " (" + mail.from + ")"
        }
        gmail.send(signin: "google", to: "me@example.com", subject: "Digest", text: "Newest: " + mail.subject)
    }
}
` },
    { id: 'table-log', group: 'Data', title: 'Keep a table of visits', desc: 'Adds a row to a table each run, then shows how many rows and the newest. See Settings → Tables.', icon: 'database', src: `workflow "Table of visits" {
    when manual

    table.insert("visits", { at: formatDate(now(), "yyyy-MM-dd HH:mm"), note: "opened" })
    set recent = table.find("visits", sort: "-_created", limit: 5)
    toast "Rows shown: " + str(recent.count)
    set gone = table.delete("visits", where: { note: "old" })
    set fixed = table.update("visits", where: { note: "opened" }, set: { seen: true })
}
` },
    { id: 'morning', group: 'Reminders & schedules', title: 'Weekday reminder', desc: 'A notification at 08:30 on weekdays.', icon: 'clock', src: `workflow "Weekday reminder" {
    at "08:30" on weekdays
    notify {
        title: "Good morning"
        message: "It is " + weekday() + ". Check your day."
    }
}
` },
    { id: 'online', group: 'Phone & device', title: 'Back online', desc: 'Notify when the phone gets internet again.', icon: 'wifi', src: `workflow "Back online" {
    when network.connects
    set kind = phone.network.type
    notify "Connected via " + kind
}
` },
    { id: 'api', group: 'Web & APIs', title: 'Call an API with a secret', desc: 'Authenticated request using a stored secret.', icon: 'key', src: `workflow "API call" {
    when manual
    set r = http.get("https://api.example.com/me", headers: { Authorization: "Bearer " + secret("api_token") })
    if r.ok {
        log "Hello " + str(r.json.name)
    } else {
        fail "API answered " + str(r.status)
    }
}
` },
    { id: 'tg-ai', group: 'AI', title: 'Telegram AI assistant', desc: 'Your bot answers every message using an AI model.', icon: 'chip', src: `workflow "Telegram AI assistant" {
    // 1. Create a bot with @BotFather and store its token as a secret named telegram_bot
    // 2. Store your AI provider key as a secret named ai_key
    // 3. Put your own chat ID below so strangers cannot use your bot
    when telegram.message(token: "telegram_bot", chat: "123456789")
    set answer = ai.chat(
        provider: "openai",
        key: "ai_key",
        model: "gpt-4o-mini",
        system: "You are a helpful assistant. Answer in at most three short sentences.",
        prompt: trigger.text
    )
    telegram.send(token: "telegram_bot", chat: trigger.chat, text: answer.text)
}
` },
    { id: 'cron-digest', group: 'Reminders & schedules', title: 'Weekday morning digest', desc: 'Cron schedule; sends the weather summary to Discord.', icon: 'calendar', src: `workflow "Weekday morning digest" {
    // Store a Discord webhook URL as a secret named discord_hook
    when cron "30 7 * * 1-5" catchup
    set battery = phone.battery.level
    set weather = http.get("https://wttr.in/?format=3")
    discord.send(webhook: "discord_hook", content: "Good morning. " + weather.body + " Phone battery: " + str(battery) + "%")
}
` },
    { id: 'push-battery', group: 'Messaging', title: 'Push alert to another phone', desc: 'Low battery sends an ntfy push anywhere.', icon: 'bell', src: `workflow "Push when battery is low" {
    when battery.level < 15
    ntfy.send(topic: "change-this-private-topic", title: "Battery low", message: "Battery is at " + str(trigger.level) + "%", priority: "high")
}
` },
    { id: 'counter', group: 'Data & files', title: 'Count runs', desc: 'Remember a number between runs.', icon: 'database', src: `workflow "Count runs" {
    when manual
    set n = recall("runs", 0)
    set n = n + 1
    remember("runs", n)
    notify "This workflow has run " + str(n) + " times"
}
` },
    { id: 'interview-mail', group: 'Messaging', title: 'Interview email → Telegram', desc: 'Watches your inbox; when an interview mail arrives, sends the date and time to Telegram.', icon: 'mail', src: `workflow "Interview email alert" {
    when email.received(host: "imap.gmail.com", user: "you@gmail.com", passwordSecret: "gmail_app_password", subject: "interview", poll: 120)
    set day = find(trigger.text, "(\\\\d{1,2}(?:st|nd|rd|th)?\\\\s+[A-Za-z]{3,9}|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)")
    set clock = find(trigger.text, "(\\\\d{1,2}(?::\\\\d{2})?\\\\s?(?:am|pm|AM|PM))")
    if day == null {
        set day = "see the mail"
    }
    if clock == null {
        set clock = "see the mail"
    }
    telegram.send(token: "telegram_bot", chat: "YOUR_CHAT_ID", text: "Interview mail from \${trigger.fromName}\\nSubject: \${trigger.subject}\\nDay: \${day}\\nTime: \${clock}")
}
` },
    { id: 'wa-forward', group: 'Messaging', title: 'Forward urgent WhatsApp to Telegram', desc: 'Reads WhatsApp notifications on this phone; forwards the ones that say “urgent”.', icon: 'message', src: `workflow "Forward urgent WhatsApp" {
    when phone.notification(app: "WhatsApp", contains: "urgent")
    telegram.send(token: "telegram_bot", chat: "YOUR_CHAT_ID", text: "WhatsApp from \${trigger.title}: \${trigger.text}")
}
` },
    { id: 'missed-call', group: 'Calls & texts', title: 'Missed call → Telegram', desc: 'Tells you who called when you miss a call.', icon: 'bell', src: `workflow "Missed call alert" {
    when phone.call(event: "missed")
    telegram.send(token: "telegram_bot", chat: "YOUR_CHAT_ID", text: "Missed call from \${trigger.number}")
}
` },
    { id: 'arrive-home', group: 'Phone & device', title: 'Arrive home', desc: 'Notifies when you get within 200 m of a place. Edit the coordinates.', icon: 'globe', src: `workflow "Arrive home" {
    when phone.place(lat: 24.8607, lon: 67.0011, radius: 200, event: "enter", label: "Home")
    notify "Welcome home"
}
` },
    { id: 'in-stock', group: 'Web & APIs', title: 'Back in stock', desc: 'Checks a page every 15 minutes; notifies when a word appears.', icon: 'globe', src: `workflow "Back in stock" {
    when web.changed(url: "https://example.com/product", mode: "appears", word: "in stock")
    notify "The page now says in stock"
}
` },
    { id: 'slack-tg', group: 'Messaging', title: 'Slack keyword → Telegram', desc: 'Sends Telegram a note when a Slack channel mentions “outage”.', icon: 'send', src: `workflow "Slack outage watch" {
    when slack.message(token: "slack_bot", channel: "C0123456789", contains: "outage")
    telegram.send(token: "telegram_bot", chat: "YOUR_CHAT_ID", text: "Slack: \${trigger.text}")
}
` },
    { id: 'sheet-row', group: 'Apps & services', title: 'New Sheets row → Telegram', desc: 'Messages you whenever a row is added to a Google Sheet (form answers, orders).', icon: 'database', src: `workflow "New sheet row" {
    when sheets.newRow(account: "google_service_account", sheet: "PASTE_SHEET_LINK", tab: "Form responses 1")
    telegram.send(token: "telegram_bot", chat: "YOUR_CHAT_ID", text: "New row: \${json.stringify(trigger.row)}")
}
` },
    { id: 'phone-api', group: 'AI', title: 'Phone as an AI API', desc: 'Your computer or another app POSTs a question to the phone; the phone answers with AI.', icon: 'chip', src: `workflow "Phone AI API" {
    when webhook.received(name: "ask", respond: "workflow")
    set answer = ai.chat(provider: "openai", key: "openai_key", model: "gpt-4o-mini", prompt: trigger.json.question)
    webhook.respond(status: 200, body: { answer: answer.text })
}
` },
    { id: 'error-report', group: 'Reminders & schedules', title: 'Report failed workflows', desc: 'One workflow that messages you whenever any other workflow fails.', icon: 'alert', src: `workflow "Failure reporter" {
    when flow.error()
    telegram.send(token: "telegram_bot", chat: "YOUR_CHAT_ID", text: "\${trigger.workflow} failed: \${trigger.message}")
}
` },
    { id: 'disk-check', group: 'Computer', title: 'Computer disk check', desc: 'Every day, asks your computer for free disk space and notifies you.', icon: 'terminal', src: `workflow "Computer disk check" {
    every 1 day
    set out = computer.run(url: "http://192.168.1.20:8787", token: "agent_token", command: "df -h / | tail -1")
    notify "Disk: " + out.stdout
}
` },
    { id: 'wa-autoreply', group: 'Calls & texts', title: 'Auto-reply to WhatsApp', desc: 'Answers a WhatsApp message that contains a keyword, from the notification’s own reply box.', icon: 'message', src: `workflow "WhatsApp auto-reply" {
    when phone.notification(app: "WhatsApp", contains: "are you free")
    phone.reply(key: "\${trigger.key}", text: "I am busy right now. I will answer you later.")
}
` },
    { id: 'missed-textback', group: 'Calls & texts', title: 'Missed call → text back', desc: 'Sends an SMS to the person you missed. Costs a normal text.', icon: 'phone', src: `workflow "Missed call text back" {
    when phone.call(event: "missed")
    phone.sms_send(to: "\${trigger.number}", text: "Sorry I missed your call. I will call you back soon.")
}
` },
    { id: 'find-phone', group: 'Calls & texts', title: 'Find my phone by text', desc: 'Text the code word to this phone: it rings loudly, blinks and texts back where it is. Change the code word.', icon: 'bell', src: `workflow "Find my phone" {
    when phone.sms(contains: "FIND-MY-PHONE-4821")
    phone.volume(stream: "alarm", change: "set", percent: 100)
    phone.flashlight(mode: "blink", times: 6)
    try {
        set here = phone.where(timeoutSeconds: 30)
        phone.sms_send(to: "\${trigger.from}", text: "Phone is here: \${here.mapsUrl}")
    } catch error {
        phone.sms_send(to: "\${trigger.from}", text: "Phone is ringing, but its location is not available right now.")
    }
    phone.sound(kind: "alarm", seconds: 20)
}
` },
    { id: 'shake-location', group: 'Phone & device', title: 'Shake to share my location', desc: 'Shake twice and a Telegram message with a map link goes out.', icon: 'globe', src: `workflow "Shake to share location" {
    when phone.shake()
    set here = phone.where()
    telegram.send(token: "telegram_bot", chat: "YOUR_CHAT_ID", text: "I am here: \${here.mapsUrl}")
    phone.buzz(pattern: "0,150,100,150")
}
` },
    { id: 'battery-voice', group: 'Phone & device', title: 'Speak a low-battery warning', desc: 'The phone says it out loud at 15%.', icon: 'battery', src: `workflow "Battery voice alert" {
    when battery.level < 15
    phone.speak(text: "Battery is low. Please plug in the charger.")
}
` },
    { id: 'meeting-silent', group: 'Phone & device', title: 'Silence the phone for meetings', desc: 'Every 5 minutes: if a calendar event is happening now, switch to vibrate.', icon: 'clock', src: `workflow "Silence in meetings" {
    every 5 minutes
    set ev = phone.events(days: 1, limit: 1)
    if ev.count > 0 and ev.next.start < timestamp() and ev.next.end > timestamp() {
        phone.ringer(mode: "vibrate")
    }
}
` }
  ];

  /* ---- Usage examples for every other step, written as a short list and turned into real workflows. ---- */
  const HINT = { sheet: '1AbCdEfGhIjKlMnOpQrStUv', repo: 'octo/cat', service: 'light.turn_on', shop: 'demo.myshopify.com', channel: '123456789', sid: 'AC123', lat: 24.86, lon: 67.0, url: 'https://example.com/a', server: 'http://192.168.1.5:8080', site: 'https://team.atlassian.net', homeserver: 'https://matrix.org',
  dc: 'us21', calendar: 'me@example.com', email: 'a@b.co', from: 'me@example.com', to: 'you@example.com', model: 'llama3', coin: 'bitcoin', currency: 'usd', domain: 'mg.example.com', sub: 'acme', project: 'OPS', number: 3, ref: 'main', file: 'deploy.yml', path: 'logs', database: 'abcdef123456', base: 'appABC123', list: 'abc123', team: 'team1', room: '!abc:matrix.org', lang: 'en', entity: 'sensor.temp', start: '2026-12-20T15:00:00', end: '2026-12-20T16:00:00', title: 'Hello', table: 'items' };
  const fill = (type, cfg) => {
    const m = F.MANIFESTS[type]; const c = Object.assign({}, cfg || {});
    for (const f of m.fields) {
      if (f.k === 'saveAs' || c[f.k] !== undefined || !f.req || (f.when && !F.whenOk(m, c, f))) continue;
      if (f.t === 'secret') c[f.k] = type.split('.')[0] + '_' + f.k;
      else if (f.t === 'select') c[f.k] = f.opts[0][0];
      else if (f.t === 'number') c[f.k] = HINT[f.k] !== undefined ? HINT[f.k] : 5;
      else if (f.t === 'kv') c[f.k] = {};
      else c[f.k] = HINT[f.k] !== undefined ? HINT[f.k] : 'example';
    }
    for (const f of m.fields) if (f.t === 'expr' && typeof c[f.k] === 'string') c[f.k] = { $expr: c[f.k] };
    return c;
  };
  function chain(ir, steps, from, port) {
    let prev = from, pp = port;
    for (const [type, cfg, branches] of steps) {
      const node = F.makeNode(ir, type, fill(type, cfg)); ir.nodes.push(node);
      if (prev) F.connect(ir, prev, pp, node.id);
      if (branches) for (const k of Object.keys(branches)) chain(ir, branches[k], node.id, k);
      prev = node.id; pp = 'next';
    }
    return prev;
  }
  const T = (id, group, title, desc, icon, trigger, steps) => {
    const t = { id, group, title, desc, icon, uses: [trigger[0]].concat(steps.map((s) => s[0])), steps };
    Object.defineProperty(t, 'src', { enumerable: true, get() { const ir = F.newIR(title); chain(ir, [trigger].concat(steps)); return F.decompile(ir).source; } });
    return t;
  };
  const M = ['trigger.manual', {}];
  const note = (text) => ['flow.nothing', { text }];
  const SAMPLES = [
    /* ---------------- Phone and device ---------------- */
    T('s-battery-report', 'Phone & device', 'Phone health report', 'Battery, network, storage and screen in one message.', 'battery', M, [
      ['phone.battery', { saveAs: 'bat' }], ['phone.wifi_info', { saveAs: 'net' }], ['phone.info', { saveAs: 'info' }], ['phone.state', { saveAs: 'sw' }], ['phone.screen', { saveAs: 'scr' }],
      ['android.toast', { message: 'Battery ${bat.level}% · ${net.type} · ${info.model}' }]]),
    T('s-charger', 'Phone & device', 'When the charger is plugged in', 'A short beep and buzz so you know it is charging.', 'battery', ['trigger.system', { event: 'charger_connected' }], [
      ['phone.beep', { tone: 'ack' }], ['phone.vibrate_pattern', { pattern: '0,200,100,200' }], ['android.notification.send', { title: 'Charging', message: 'Charger connected' }]]),
    T('s-bedtime', 'Phone & device', 'Bedtime mode', 'At 22:30: do not disturb, dim the screen, mute the ringer, Bluetooth off, alarm for 6:45.', 'clock', ['trigger.daily', { time: '22:30' }], [
      ['phone.dnd', { mode: 'priority' }], ['phone.brightness', { mode: 'manual', percent: 15 }], ['phone.ringer', { mode: 'vibrate' }], ['phone.volume_set', { stream: 'music', change: 'set', percent: 20 }], ['phone.radio', { radio: 'bluetooth', state: 'off' }], ['phone.alarm', { hour: 6, minute: 45, label: 'Wake up' }]]),
    T('s-pause', 'Reminders & schedules', 'Follow up later (even if Flow is closed)', 'Does something now, pauses for an hour and carries on afterwards, even if you close Flow.', 'hourglass', ['trigger.manual', {}], [['android.toast', { message: 'Started. Follow-up in 1 hour.' }], ['flow.pause', { amount: 1, unit: 'hours' }], ['android.notification.send', { title: 'Follow up', message: 'An hour has passed.' }]]),
    T('s-flash', 'Phone & device', 'Blink the flashlight for attention', 'Three blinks when a workflow of yours fails.', 'vibrate', ['trigger.error', {}], [['phone.flashlight', { mode: 'blink', times: 3, ms: 250 }], ['phone.vibrate_pattern', { pattern: '300' }]]),
    T('s-panic', 'Phone & device', 'Shake for panic alarm', 'Shake: alarm volume to full first, then flash, siren, SMS and vibration start together. With the screen off, turn on “Keep the CPU awake” in Settings.', 'bell', ['trigger.shake', {}], [
      ['phone.volume_set', { stream: 'alarm', change: 'set', percent: 100 }],
      ['flow.parallel', {}, {
        p1: [['phone.flashlight', { mode: 'blink', times: 10, ms: 200 }]],
        p2: [['phone.sound', { kind: 'alarm', seconds: 15 }]],
        p3: [['phone.sms_send', { to: '+10000000000', text: 'I need help. Shake alarm was triggered.' }]],
        p4: [['phone.vibrate_pattern', { pattern: '0,500,200,500,200,500' }]]}]]),
    T('s-widget', 'Phone & device', 'Home-screen button', 'A button on your home screen (Flow buttons widget) that starts this. Here: share where you are by text.', 'touch', ['trigger.widget', { label: 'I am here' }], [
      ['android.notification.send', { title: 'Button pressed', message: 'The home-screen button worked.' }]]),
    T('s-app-opened', 'Phone & device', 'Daily limit for an app', 'When you open the app, Flow watches its time today. At the limit it sends you Home and shows a full-screen message. Opening it again stays blocked. Needs Usage access, Screen control and Display over other apps.', 'app', ['trigger.app_opened', { app: 'com.facebook.katana' }], [
      ['phone.app_limit', { package: 'com.facebook.katana', limit: 15, unit: 'minutes', message: 'You have used your 15 minutes for today.' }]]),
    T('s-share-note', 'Phone & device', 'Share to Flow: save a note', 'Share any text to Flow and it is added to notes.txt in Downloads.', 'download', ['trigger.share', {}], [
      ['android.clipboard.write', { text: '${trigger.text}' }], ['file.save', { data: 'trigger.text', name: 'notes.txt', where: 'downloads', exists: 'append' }], ['android.toast', { message: 'Saved to notes.txt' }]]),
    T('s-intent', 'Phone & device', 'React to a Tasker signal', 'Another app sends the signal “my.signal”; Flow wakes the screen and says so.', 'rocket', ['trigger.intent', { name: 'my.signal' }], [
      ['flow.log', { message: 'Signal received' }], ['phone.wake', { seconds: 5 }], ['phone.speak', { text: 'Signal received' }]]),
    T('s-where', 'Phone & device', 'Where am I', 'Find your location and open it in maps, or share the link.', 'map', M, [
      ['phone.location', { saveAs: 'loc' }], ['phone.maps', { query: '${loc.lat},${loc.lon}', mode: 'search' }], ['phone.share', { text: '${loc.mapsUrl}' }], ['android.open_url', { url: '${loc.mapsUrl}' }]]),
    T('s-sensor', 'Phone & device', 'Dim when it is dark', 'Every 10 minutes read the light sensor and lower brightness in the dark.', 'sun', ['trigger.interval', { every: 10, unit: 'minutes' }], [
      ['phone.sensor', { sensor: 'light', saveAs: 'light' }], ['logic.if', { condition: 'light.value < 20' }, { true: [['phone.brightness', { mode: 'manual', percent: 20 }]], false: [['phone.brightness', { mode: 'auto' }]] }]]),
    T('s-apps', 'Phone & device', 'App housekeeping', 'List apps, check one, open it, stop it or open its store page.', 'app', M, [
      ['phone.apps', { saveAs: 'apps' }], ['phone.timer', { seconds: 900, label: 'Time is up' }], ['phone.screen_time', { package: 'com.instagram.android', saveAs: 'ig' }], ['phone.current_app', { saveAs: 'front' }], ['phone.popup', { message: 'Time for a break', buttons: 'OK' }], ['phone.popup_close', {}], ['phone.app_info', { package: 'com.whatsapp', saveAs: 'wa' }], ['phone.app_open', { package: 'com.whatsapp' }], ['phone.app_stop', { package: 'com.example.noisy' }],
      ['phone.app_store', { package: 'com.whatsapp' }], note('Uninstalling asks you to confirm on screen.'), ['phone.app_uninstall', { package: 'com.example.old' }]]),
    T('s-wallpaper', 'Phone & device', 'New wallpaper every day', 'Download a picture and set it as wallpaper.', 'sun', ['trigger.daily', { time: '07:00' }], [
      ['phone.file_download', { url: 'https://picsum.photos/1080/2000', path: 'wallpaper.jpg', where: 'flow' }], ['phone.wallpaper', { path: 'wallpaper.jpg', which: 'both' }]]),
    T('s-screen', 'Phone & device', 'Tap through an app for me', 'Opens an app, waits for a button, taps, types and reads the screen. Needs Screen control.', 'touch', M, [
      ['phone.app_open', { package: 'com.android.settings' }], ['phone.ui_wait', { text: 'Network', timeoutSeconds: 10, saveAs: 'seen' }], ['phone.ui_click', { text: 'Network' }], ['phone.ui_scroll', { direction: 'down' }],
      ['phone.ui_type', { value: 'hello' }], ['phone.ui_read', { saveAs: 'screen' }], ['phone.ui_global', { to: 'home' }]]),
    T('s-input', 'Phone & device', 'Tap at a place on screen', 'Touch a point on screen without Screen control. Needs root or Shizuku.', 'touch', M, [
      ['phone.input', { what: 'tap', x: 540, y: 1200 }], ['phone.settings_open', { page: 'wifi' }], ['phone.intent', { intentAction: 'android.settings.SETTINGS' }]]),
    T('s-settings', 'Phone & device', 'Read and change a system setting', 'Reads the screen timeout, then sets it to one minute.', 'settings', M, [
      ['phone.setting_get', { namespace: 'system', key: 'screen_off_timeout', saveAs: 'old' }], ['phone.setting_put', { namespace: 'system', key: 'screen_off_timeout', value: '60000' }]]),
    T('s-restart', 'Phone & device', 'Restart the phone at 4 am', 'Needs root or Shizuku.', 'power', ['trigger.daily', { time: '04:00' }], [['phone.power', { mode: 'reboot' }]]),
    T('s-sound', 'Phone & device', 'Play sounds and media', 'System sound, a file, then pause the music.', 'volume', M, [
      ['phone.volume_get', { stream: 'music', saveAs: 'vol' }], ['phone.sound', { kind: 'notification', seconds: 2 }], ['phone.audio', { source: 'content://media/internal/audio/media/1' }], ['phone.media_key', { key: 'play_pause' }], ['phone.speak', { text: 'Volume is ${vol.percent} percent' }]]),
    T('s-camera', 'Phone & device', 'Take a picture and record a sound', 'Front camera photo and a 10 second recording, saved in Downloads. Works with the screen off if Display over other apps is allowed.', 'camera', ['trigger.shake', {}], [
      ['phone.camera_photo', { camera: 'front', where: 'downloads' }], ['phone.mic_record', { seconds: 10, where: 'downloads' }]]),
    T('s-shizuku', 'Phone & device', 'Give an app a permission for good', 'Uses Shizuku, set up in Settings → Shizuku.', 'lock', M, [
      ['phone.shizuku_grant', { package: 'com.example.app', kind: 'permission', name: 'READ_LOGS' }], ['phone.shizuku_grant', { package: 'com.example.app', kind: 'appop', name: 'RUN_ANY_IN_BACKGROUND', mode: 'allow' }]]),
    T('s-bluetooth', 'Phone & device', 'Bluetooth devices', 'List paired devices and switch Bluetooth on.', 'wifi', M, [['phone.bluetooth_paired', { saveAs: 'devices' }], ['phone.radio', { radio: 'bluetooth', state: 'on' }], ['android.toast', { message: '${devices.count} paired devices' }]]),
    T('s-calendar', 'Phone & device', 'Calendar on the phone', 'Read what is next and add an event.', 'calendar', M, [
      ['phone.calendar_events', { days: 2, saveAs: 'ev' }], ['phone.calendar_add', { title: 'Call the bank', start: '2027-01-05 10:00', minutes: 30 }]]),
    /* ---------------- Calls and texts ---------------- */
    T('s-sms-read', 'Calls & texts', 'Read my latest texts', 'Reads the inbox, keeps the last three and shows them.', 'message', M, [
      ['phone.sms_read', { box: 'inbox', limit: 10, saveAs: 'sms' }], ['data.limit', { list: 'sms.items', count: 3, from: 'first', saveAs: 'few' }], ['android.notification.send', { title: 'Latest texts', message: '${few}' }]]),
    T('s-sms-send', 'Calls & texts', 'Send a text', 'Sends a text message, or opens a draft you send yourself.', 'message', M, [
      ['phone.sms_send', { to: '+15551234567', text: 'On my way' }], ['sms.compose', { to: '+15551234567', text: 'Draft: I will be late' }]]),
    T('s-calls', 'Calls & texts', 'Call log summary', 'How many calls did I miss recently?', 'phone', M, [
      ['phone.call_log', { kind: 'missed', limit: 20, saveAs: 'missed' }], ['android.notification.send', { title: 'Missed calls', message: '${missed.count} missed calls' }]]),
    T('s-autoanswer', 'Calls & texts', 'Answer, wait, hang up', 'Answers a ringing call, waits 20 seconds and hangs up.', 'phone', ['trigger.call', { event: 'ringing' }], [['phone.call_answer', {}], ['flow.wait', { seconds: 20 }], ['phone.call_end', {}]]),
    T('s-call', 'Calls & texts', 'Call a number', 'Places the call at once; or just open the dialer with the number.', 'phone', M, [['phone.call_start', { number: '+15551234567' }], ['phone.dial', { number: '+15551234567' }]]),
    T('s-contacts', 'Calls & texts', 'Save unknown senders', 'When a text comes in, look the sender up; if unknown, add a contact.', 'user', ['trigger.sms', {}], [
      ['phone.contact_find', { query: '${trigger.from}', saveAs: 'who' }], ['logic.if', { condition: 'who.count == 0' }, { true: [['phone.contact_add', { name: 'New sender', phone: '${trigger.from}' }]] }]]),
    T('s-notif-reply', 'Calls & texts', 'Reply from a notification', 'Answers a WhatsApp notification and dismisses it.', 'bell', ['trigger.notification', { app: 'com.whatsapp' }], [
      ['phone.notif_reply', { text: 'I will call you back soon.' }], ['phone.notif_dismiss', {}]]),
    T('s-notif-list', 'Calls & texts', 'What notifications do I have?', 'Lists them, opens the newest and presses a button on it.', 'bell', M, [
      ['phone.notif_list', { limit: 5, saveAs: 'n' }], ['phone.notif_open', {}], ['phone.notif_press', { button: 'Mark as read' }]]),
    T('s-whatsapp', 'Calls & texts', 'Open a WhatsApp chat with a message', 'Free: opens the chat with the text typed. Choose whether you tap Send or Flow does.', 'message', M, [['whatsapp.open', { to: '+15551234567', text: 'Hello!' }], ['email.compose', { to: 'me@example.com', subject: 'Notes', text: 'Hi' }]]),
    T('s-sendphoto', 'Calls & texts', 'Take a photo and send it on WhatsApp', 'Photo with the back camera, sent to one number as a WhatsApp picture. Flow can press Send for you.', 'camera', M, [['phone.camera_photo', { camera: 'back', where: 'flow', saveAs: 'photo' }], ['whatsapp.open', { to: '923001234567', text: 'Photo from my phone', where: 'flow', path: '${photo.path}', autoSend: 'true' }]]),
    T('s-mailphoto', 'Messaging', 'Email a photo from my own mailbox', 'Takes a photo and emails it as an attachment through Gmail’s SMTP, with no app opening.', 'camera', M, [['phone.camera_photo', { camera: 'back', where: 'flow', saveAs: 'photo' }], ['email.smtp', { provider: 'gmail', user: 'you@gmail.com', passwordSecret: 'gmail_app_password', to: 'you@gmail.com', subject: 'Photo from my phone', text: 'Sent by Flow.', where: 'flow', path: '${photo.path}' }]]),
    { id: 'mail-attach-save', group: 'Messaging', title: 'Save email attachments', desc: 'When a mail with “invoice” in the subject arrives, saves its attachments in Flow’s folder (mail/…) and tells you.', icon: 'mail', src: `workflow "Save invoice attachments" {
    when email.received(host: "imap.gmail.com", user: "you@gmail.com", passwordSecret: "gmail_app_password", subject: "invoice", saveFiles: "true", poll: 300)
    notify "Mail from " + trigger.fromName + " had " + str(len(trigger.files)) + " file(s)"
}
` },
    { id: 'share-inbox', group: 'Files & data', title: 'Share anything to Flow', desc: 'Use Android’s Share button on a photo or file in any app; Flow keeps a copy in its folder and replies with a notification.', icon: 'link', src: `workflow "Keep shared files" {
    when phone.share()
    notify "Saved " + trigger.fileName + " in Flow’s folder (" + trigger.file + ")"
}
` },
    /* ---------------- Reminders and schedules ---------------- */
    T('s-weather', 'Reminders & schedules', 'Morning briefing', 'Weather and the top news at 7:30.', 'sun', ['trigger.daily', { time: '07:30' }], [
      ['weather.now', { lat: 24.86, lon: 67.0, saveAs: 'w' }], ['hn.top', { limit: 3, saveAs: 'news' }], ['android.notification.send', { title: 'Good morning', message: '${w.temp}°C, wind ${w.wind} km/h. Top story: ${news.stories}' }]]),
    T('s-repeat', 'Reminders & schedules', 'Beep three times', 'A loop: beep, wait, repeat.', 'loop', M, [
      ['loop.repeat', { count: 3 }, { body: [['phone.beep', { tone: 'alert' }], ['flow.wait', { seconds: 1 }]] }], ['android.toast', { message: 'Done' }]]),
    T('s-stop', 'Reminders & schedules', 'Stop at night', 'Do nothing before 7: a stop in the middle of a workflow.', 'stop', ['trigger.interval', { every: 30, unit: 'minutes' }], [
      ['logic.if', { condition: 'hour() < 7' }, { true: [['flow.stop', {}]] }], ['flow.log', { message: 'Awake hours' }], ['flow.fail', { message: 'Something went wrong' }]]),
    { id: 'called-helper', group: 'Reminders & schedules', title: 'A helper other workflows can call', desc: 'Takes a name, returns a greeting. Call it with “Run another workflow”.', icon: 'rocket', src: `workflow "Greeter" {
    when flow.called(inputs: "name")
    set result = "Hello " + trigger.input.name
}
` },
    T('s-run', 'Reminders & schedules', 'Run another workflow', 'Calls “Low battery alert” and gets its result back.', 'rocket', ['trigger.cron', { expr: '0 9 * * 1-5' }], [['flow.run', { name: 'Low battery alert' }], note('This step starts a different workflow by name.')]),
    T('s-set', 'Reminders & schedules', 'Counter you keep', 'Remember a number between runs and show it.', 'variable', M, [
      ['data.recall', { key: 'visits', saveAs: 'n' }], ['transform.set', { name: 'next', value: 'num(n) + 1' }], ['data.remember', { key: 'visits', value: 'next' }], ['data.forget', { key: 'old_visits' }], ['flow.tag', { tag: 'visit', value: 'next' }], ['android.toast', { message: 'Run number ${next}' }]]),
    /* ---------------- Messaging ---------------- */
    T('s-broadcast', 'Messaging', 'One alert to every chat app', 'Keep only the lines for the apps you use.', 'send', M, [
      ['slack.send', { text: 'Server restarted' }], ['slack.bot', { channel: 'C0123456', text: 'Server restarted' }], ['discord.bot', { channel: '123456789', text: 'Server restarted' }], ['teams.send', { text: 'Server restarted' }],
      ['gchat.send', { text: 'Server restarted' }], ['mattermost.send', { text: 'Server restarted' }], ['rocketchat.send', { text: 'Server restarted' }], ['matrix.send', { text: 'Server restarted' }]]),
    T('s-push', 'Messaging', 'Push to my phone four ways', 'ntfy, Pushover, Pushbullet or Gotify: keep what you use.', 'bell', M, [
      ['ntfy.send', { topic: 'my-flow-alerts', message: 'Backup finished' }], ['pushover.send', { message: 'Backup finished' }], ['pushbullet.push', { title: 'Flow', body: 'Backup finished' }], ['gotify.send', { message: 'Backup finished' }]]),
    T('s-email', 'Messaging', 'Send an email, any provider', 'SMTP (Gmail, Outlook…), Resend, SendGrid, Mailgun or Brevo.', 'mail', M, [
      ['email.smtp', { provider: 'gmail', user: 'me@gmail.com', to: 'you@example.com', subject: 'Report', text: 'Hello' }], ['email.resend', { from: 'me@example.com', to: 'you@example.com', subject: 'Report', text: 'Hello' }],
      ['sendgrid.send', { from: 'me@example.com', to: 'you@example.com', subject: 'Report', text: 'Hello' }], ['mailgun.send', { from: 'me@example.com', to: 'you@example.com', subject: 'Report', text: 'Hello' }],
      ['brevo.send', { from: 'me@example.com', to: 'you@example.com', subject: 'Report', text: 'Hello' }]]),
    T('s-photo-tg', 'Messaging', 'Photo to Telegram', 'Shake the phone: send a picture to your chat.', 'camera', ['trigger.shake', {}], [
      ['telegram.photo', { chat: '123456789', url: 'https://picsum.photos/800', caption: 'Shaken!' }], ['whatsapp.send', { to: '15551234567', text: 'Shaken!' }], ['twilio.send', { channel: 'sms', to: '+15551234567', text: 'Shaken!' }]]),
    T('s-discord-in', 'Messaging', 'Discord keyword → notification', 'Watches a channel and notifies you when someone says “deploy”.', 'message', ['trigger.discord', { channel: '123456789', contains: 'deploy' }], [
      ['android.notification.send', { title: 'Discord', message: '${trigger.text}' }]]),
    /* ---------------- Files and data ---------------- */
    T('s-clean', 'Files & data', 'Clean a list and save it as CSV', 'Download JSON, tidy it, convert to CSV and save in Downloads.', 'file', M, [
      ['http.request', { method: 'GET', url: 'https://jsonplaceholder.typicode.com/users', saveAs: 'r' }], ['data.clean', { data: 'r.json', saveAs: 'clean' }], ['data.convert', { data: 'clean', to: 'csv', saveAs: 'csv' }],
      ['file.save', { data: 'csv', name: 'users.csv', where: 'downloads' }]]),
    T('s-pdf', 'Files & data', 'Make a PDF report', 'A tidy PDF from a list of apps.', 'doc', M, [
      ['phone.apps', { saveAs: 'apps' }], ['data.sort', { list: 'apps.items', by: 'item.name', order: 'asc', saveAs: 'sorted' }], ['data.limit', { list: 'sorted', count: 50, from: 'first', saveAs: 'top' }],
      ['file.save', { data: 'top', name: 'Apps report', format: 'pdf', title: 'Installed apps', where: 'documents' }]]),
    T('s-lists', 'Files & data', 'Top stories, filtered', 'Filter, reshape, sort, limit, remove duplicates and count a list.', 'list', M, [
      ['hn.top', { saveAs: 'hn' }], ['data.filter', { list: 'hn.stories', where: 'item.points > 100', saveAs: 'good' }], ['data.map', { list: 'good', to: 'item.title', saveAs: 'titles' }],
      ['data.sort', { list: 'titles', order: 'asc', saveAs: 'sorted' }], ['data.limit', { list: 'sorted', count: 5, from: 'first', saveAs: 'five' }], ['data.unique', { list: 'five', saveAs: 'uniq' }],
      ['data.aggregate', { list: 'uniq', op: 'join', sep: ', ', saveAs: 'line' }], ['android.toast', { message: '${line}' }]]),
    T('s-parse', 'Files & data', 'Read text as data', 'Turn pasted CSV or JSON into a list and convert it to Markdown.', 'list', M, [
      ['android.clipboard.read', { saveAs: 'clip' }], ['data.parse', { text: 'clip', saveAs: 'rows' }], ['data.convert', { data: 'rows', to: 'md', title: 'From clipboard', saveAs: 'md' }], ['file.save', { data: 'md', name: 'clipboard.md', where: 'documents' }]]),
    T('s-xml', 'Files & data', 'Convert XML', 'Copy some XML, read it as data and write it back, tidy and indented.', 'list', M, [
      ['android.clipboard.read', { saveAs: 'clip' }], ['data.xmlParse', { text: 'clip', attributes: 'yes', saveAs: 'doc' }], ['data.xmlBuild', { value: 'doc', pretty: 'yes', saveAs: 'xml' }], ['file.save', { data: 'xml', name: 'tidy.xml', where: 'documents' }]]),
    T('s-markdown', 'Files & data', 'Markdown to a web page', 'Copy Markdown text, turn it into HTML and save it; also shows the way back.', 'doc', M, [
      ['android.clipboard.read', { saveAs: 'clip' }], ['text.markdownToHtml', { text: 'clip', saveAs: 'html' }], ['text.htmlToMarkdown', { html: 'html', saveAs: 'back' }], ['file.save', { data: 'html', name: 'note.html', where: 'documents' }]]),
    T('s-files', 'Files & data', 'Tidy a folder', 'List files, check one, read it, delete old files.', 'file', ['trigger.daily', { time: '03:00' }], [
      ['phone.file_list', { where: 'downloads', saveAs: 'files' }], ['loop.foreach', { item: 'f', list: 'files.items' }, { body: [['flow.log', { message: 'Found ${f.name}' }]] }],
      ['phone.file_exists', { path: 'old.log', where: 'flow', saveAs: 'has' }], ['phone.file_read', { path: 'old.log', where: 'flow', saveAs: 'txt' }], ['phone.file_delete', { path: 'old.log', where: 'flow' }]]),
    T('s-sheets', 'Files & data', 'Google Sheet to notification', 'Read rows from a sheet and add a row.', 'database', M, [
      ['sheets.read', { saveAs: 'rows' }], ['sheets.append', { row: '["Flow", now()]' }], ['android.toast', { message: '${rows.count} rows' }]]),
    /* ---------------- AI ---------------- */
    T('s-ai-local', 'AI', 'Summarise on the phone', 'A model file on the phone answers; nothing leaves it.', 'chip', ['trigger.share', {}], [['ai.local', { prompt: 'Summarise in two sentences: ${trigger.text}', saveAs: 'ans' }], ['android.notification.send', { title: 'Summary', message: '${ans.text}' }]]),
    T('s-ai-more', 'AI', 'Other AI options', 'Ollama on your computer, Hugging Face, and a picture from OpenAI.', 'chip', M, [
      ['ollama.chat', { prompt: 'Say hello', saveAs: 'o' }], ['hf.infer', { input: 'I love this phone', saveAs: 'h' }], ['ai.image', { prompt: 'A calm lake at sunrise', saveAs: 'img' }]]),
    /* ---------------- Web and APIs ---------------- */
    T('s-web-tools', 'Web & APIs', 'Handy lookups', 'Currency, crypto, a place, Wikipedia, your IP and a short link.', 'globe', M, [
      ['fx.convert', { amount: 100, from: 'USD', to: 'PKR', saveAs: 'fx' }], ['crypto.price', { coin: 'bitcoin', currency: 'usd', saveAs: 'btc' }], ['geo.find', { query: 'Lahore', saveAs: 'place' }],
      ['wiki.summary', { title: 'Lahore', saveAs: 'wiki' }], ['ip.info', { saveAs: 'me' }], ['url.shorten', { url: 'https://example.com/a/very/long/link', saveAs: 'short' }]]),
    T('s-site', 'Web & APIs', 'Is my site up?', 'Check a website every 10 minutes and ping a hook if it is down.', 'globe', ['trigger.interval', { every: 10, unit: 'minutes' }], [
      ['http.check', { url: 'https://example.com', saveAs: 'ck' }], ['logic.if', { condition: 'ck.up == false' }, { true: [['hook.post', { url: 'site_alert_hook', body: '{ down: true }' }]] }]]),
    T('s-feed', 'Web & APIs', 'New blog post → notification', 'Watches a feed; reads it on demand too.', 'link', ['trigger.rss', { url: 'https://hnrss.org/frontpage' }], [
      ['android.notification.send', { title: 'New post', message: '${trigger.title}' }], ['rss.read', { url: 'https://hnrss.org/frontpage', limit: 5, saveAs: 'feed' }]]),
    T('s-hook', 'Web & APIs', 'Answer a webhook', 'Other services call your phone; it replies with the time.', 'link', ['trigger.webhook', { name: 'ping', respond: 'workflow' }], [['webhook.respond', { status: 200, body: '{ ok: true, time: now() }' }]]),
    T('s-ha', 'Web & APIs', 'Home Assistant', 'Read a light and turn it on.', 'sun', M, [['ha.state', { entity: 'light.living_room', saveAs: 'light' }], ['ha.call', { service: 'light.turn_on', data: { entity_id: 'light.living_room' } }]]),
    T('s-github', 'Web & APIs', 'GitHub helper', 'Open an issue, comment, run a workflow, or open a GitLab issue.', 'code', M, [
      ['github.issue', { repo: 'octo/cat', title: 'Bug', body: 'Found by Flow' }], ['github.comment', { repo: 'octo/cat', number: 1, body: 'Looks good' }], ['github.dispatch', { repo: 'octo/cat', workflow: 'build.yml', ref: 'main' }],
      ['gitlab.issue', { project: 'group/project', title: 'Bug' }]]),
    /* ---------------- Apps and services ---------------- */
    T('s-tasks', 'Apps & services', 'Add a task to my to-do app', 'Todoist, Asana, ClickUp, Trello, Linear or Jira: keep what you use.', 'check', M, [
      ['todoist.task', { content: 'Buy milk' }], ['asana.task', { name: 'Buy milk' }], ['clickup.task', { name: 'Buy milk' }], ['trello.card', { name: 'Buy milk' }], ['linear.issue', { title: 'Buy milk' }], ['jira.issue', { summary: 'Buy milk' }]]),
    T('s-notes', 'Apps & services', 'Notion', 'Add a page and read a database.', 'doc', M, [['notion.page', { title: 'From Flow' }], ['notion.query', { saveAs: 'db' }]]),
    T('s-db', 'Apps & services', 'Save a record in a database', 'Airtable, Supabase or Firebase.', 'database', M, [
      ['airtable.add', { fields: { Name: 'Flow' } }], ['airtable.list', { saveAs: 'a' }], ['supabase.insert', { table: 'events', row: { name: 'Flow' } }], ['supabase.select', { table: 'events', saveAs: 's' }], ['firebase.set', { path: 'events/latest', value: { name: 'Flow' } }]]),
    T('s-google', 'Apps & services', 'Google Calendar and Drive', 'See what is coming up, add an event, list recent files.', 'calendar', M, [
      ['gcal.list', { saveAs: 'ev' }], ['gcal.add', { title: 'Review', start: '2027-01-05T10:00:00', end: '2027-01-05T10:30:00' }], ['gdrive.list', { saveAs: 'files' }]]),
    T('s-shop', 'Apps & services', 'Shop and payments check', 'Stripe balance, latest charges and store orders.', 'database', M, [
      ['stripe.balance', { saveAs: 'bal' }], ['stripe.charges', { saveAs: 'ch' }], ['shopify.orders', { saveAs: 'so' }], ['woo.orders', { saveAs: 'wo' }]]),
    T('s-crm', 'Apps & services', 'Customers', 'Add a contact to HubSpot, a subscriber to Mailchimp and a Zendesk ticket.', 'user', M, [
      ['hubspot.contact', { email: 'jo@example.com' }], ['mailchimp.add', { email: 'jo@example.com' }], ['zendesk.ticket', { subject: 'Question', body: 'Hello' }]]),
    /* ---------------- Computer ---------------- */
    T('s-shell', 'Computer', 'Run commands', 'On the phone, in Termux, on your computer, or through an MCP server.', 'terminal', M, [
      ['shell.run', { command: 'ls /sdcard | head', as: 'app', saveAs: 'ls' }], ['termux.run', { command: 'uname -a', saveAs: 'u' }], ['computer.run', { command: 'df -h', saveAs: 'd' }],
      ['mcp.tools', { saveAs: 'tools' }], ['mcp.call', { tool: 'search', args: { q: 'flow' }, saveAs: 'found' }]]),
  ];
  F.SAMPLES = SAMPLES;
  F.TEMPLATE_GROUPS = ['Phone & device', 'Calls & texts', 'Reminders & schedules', 'Messaging', 'Files & data', 'AI', 'Web & APIs', 'Apps & services', 'Computer'];
  
  /* What a person should know before picking an example: what it does step by step, what it needs, what it can touch. Computed once per example. */
  const INFO = {};
  F.templateInfo = (t) => {
    if (INFO[t.id]) return INFO[t.id];
    let ir = null; try { const r = F.compile(t.src); ir = r.ir; } catch (e) { /* shown without steps */ }
    const out = { steps: [], setup: 'ready', why: [], can: [], advanced: false };
    if (ir) {
      const order = []; const seen = new Set();
      const go = (id) => { while (id && !seen.has(id)) { seen.add(id); const n = ir.nodes.find((x) => x.id === id); if (!n) break; order.push(n); for (const e of ir.edges) if (e.from.node === id && e.from.port !== 'next') go(e.to.node); const nx = F.edgeFrom(ir, id, 'next'); id = nx ? nx.to.node : null; } };
      const trig = ir.nodes.find((n) => n.kind === 'trigger'); if (trig) go(trig.id);
      out.steps = order.map((n) => { const m = F.MANIFESTS[n.type]; let sm = ''; try { sm = m ? m.summary(n.config || {}) : ''; } catch (e) { /* none */ } return { label: m ? m.label : n.type, summary: sm, trigger: n.kind === 'trigger' }; });
      for (const n of ir.nodes) {
        const m = F.MANIFESTS[n.type]; if (!m) continue;
        if (F.isAdvanced(n.type)) { out.advanced = true; if (/shell|termux|computer|mcp|shizuku|webhook|cron/.test(n.type)) out.setup = 'advanced'; }
        if (m.fields.some((f) => f.t === 'secret' && n.config && n.config[f.k])) { if (out.setup === 'ready') out.setup = 'account'; if (!out.why.includes('an account, token or key')) out.why.push('an account, token or key'); }
        if (/^ai\.local$|^ollama\./.test(n.type)) { if (out.setup === 'ready') out.setup = 'account'; out.why.push('a downloaded AI model'); }
      }
      if (/secret\(/.test(JSON.stringify(ir.nodes.map((n) => n.config))) && out.setup === 'ready') { out.setup = 'account'; out.why.push('an account, token or key'); }
      if (F.safety) out.can = F.safety.summarize(ir).can;
    }
    return (INFO[t.id] = out);
  };
F.TEMPLATES = TEMPLATES.concat(SAMPLES);
})();
