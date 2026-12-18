/* Safety summary: says in plain words what a workflow can do to the phone, and warns when private data can reach an outbound step.
   Pure functions over the workflow model, so they are tested without a screen. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});

  /* what a step can do, in words a person would use */
  const CAN = [
    [/^(phone\.sms_send)$/, 'Send text messages (your carrier may charge for them)'],
    [/^(phone\.sms_read|trigger\.sms)$/, 'Read your text messages'],
    [/^(phone\.call_start|phone\.call_end|phone\.call_answer|phone\.dial)$/, 'Place, answer or end phone calls'],
    [/^(phone\.call_log|trigger\.call)$/, 'See who calls you and your call history'],
    [/^(phone\.contact_find|phone\.contact_add)$/, 'Read or add contacts'],
    [/^(trigger\.notification|phone\.notif_)/, 'Read and act on notifications from your other apps'],
    [/^(trigger\.location|phone\.location|phone\.maps)$/, 'Know where you are'],
    [/^(phone\.calendar_events|phone\.calendar_add|gcal\.)/, 'Read or change your calendar'],
    [/^phone\.camera_photo$/, 'Take photos with the camera'],
    [/^phone\.mic_record$/, 'Record sound with the microphone'],
    [/^phone\.share_file$/, 'Share your files and pictures with other apps'],
    [/^(phone\.ui_|trigger\.app_opened)/, 'Watch the screen and press buttons for you'],
    [/^(shell\.run|termux\.run|computer\.run|mcp\.)/, 'Run commands'],
    [/^phone\.shizuku_grant$/, 'Give apps extra permissions through Shizuku'],
    [/^(phone\.app_uninstall)$/, 'Uninstall apps'],
    [/^(phone\.app_stop)$/, 'Force-stop apps'],
    [/^(phone\.setting_put|phone\.brightness|phone\.dnd|phone\.radio|phone\.ringer|phone\.volume_set|phone\.power|phone\.wallpaper)$/, 'Change phone settings (volume, brightness, radios, Do Not Disturb)'],
    [/^(file\.|phone\.file_)/, 'Read, write or delete files'],
    [/^(phone\.apps|phone\.app_info|phone\.app_open)$/, 'See and open your installed apps'],
    [/^(phone\.clipboard|android\.clipboard\.)/, 'Use the clipboard'],
    [/^android\.clipboard\.read$/, 'Read what you copied'],
  ];
  /* steps that read something private */
  const SOURCE = [
    [/^trigger\.sms$|^phone\.sms_read$/, 'text messages'],
    [/^trigger\.notification$|^phone\.notif_list$/, 'notifications'],
    [/^trigger\.call$|^phone\.call_log$/, 'call details'],
    [/^trigger\.location$|^phone\.location$/, 'your location'],
    [/^phone\.contact_find$/, 'contacts'],
    [/^phone\.calendar_events$|^gcal\.list$/, 'calendar events'],
    [/^android\.clipboard\.read$/, 'the clipboard'],
    [/^phone\.camera_photo$/, 'a photo'],
    [/^phone\.mic_record$/, 'a recording'],
    [/^phone\.ui_read$/, 'what is on the screen'],
    [/^phone\.file_read$/, 'a file'],
    [/^trigger\.email$/, 'email'],
    [/^phone\.apps$|^phone\.bluetooth_paired$/, 'your device details'],
  ];
  const SINK_CATS = new Set(['Messaging', 'Productivity', 'Dev', 'CRM & Sales', 'Google']);
  const SINK_TYPES = /^(http\.request|hook\.post|phone\.sms_send|sheets\.append|airtable\.add|supabase\.insert|firebase\.set|ai\.chat|ai\.image|hf\.infer|webhook\.respond|data\.remember)$/;
  const NOT_SINK = /^(sms\.compose|email\.compose|whatsapp\.open)$/; // these only open the app for the person to confirm
  const first = (list, type) => { for (const [re, text] of list) if (re.test(type)) return text; return null; };
  const label = (type) => { const m = F.MANIFESTS[type]; return m ? m.label : type; };
  const autoWa = (n) => !!n && (n.type === 'whatsapp.open' || n.type === 'phone.share_file' || n.type === 'sms.compose' || n.type === 'email.compose') && (n.config && (n.config.autoSend === 'true' || n.config.autoSend === true));
  const isSink = (type, n) => {
    if (autoWa(n)) return true;
    if (NOT_SINK.test(type)) return false;
    const m = F.MANIFESTS[type]; if (!m) return false;
    if (SINK_TYPES.test(type)) return true;
    return SINK_CATS.has(m.category) && m.kind === 'action';
  };

  function reachable(ir, from) {
    const out = new Set(); const stack = [from];
    while (stack.length) { const id = stack.pop(); for (const e of ir.edges) if (e.from.node === id && !out.has(e.to.node)) { out.add(e.to.node); stack.push(e.to.node); } }
    return out;
  }

  function summarize(ir) {
    const can = []; const seen = new Set();
    for (const n of ir.nodes) {
      const t = first(CAN, n.type); if (t && !seen.has(t)) { seen.add(t); can.push(t); }
      if (autoWa(n)) for (const t3 of ['Send messages and files by pressing Send for you', 'Watch the screen and press buttons for you']) if (!seen.has(t3)) { seen.add(t3); can.push(t3); }
      if (n.type === 'http.request' || isSink(n.type, n)) { const t2 = 'Send information over the internet'; if (!seen.has(t2) && F.MANIFESTS[n.type] && n.type !== 'phone.sms_send' && n.type !== 'data.remember') { seen.add(t2); can.push(t2); } }
    }
    const flows = [];
    for (const s of ir.nodes) {
      const what = first(SOURCE, s.type); if (!what) continue;
      const down = reachable(ir, s.id);
      for (const id of down) {
        const k = ir.nodes.find((x) => x.id === id); if (!k || !isSink(k.type, k)) continue;
        flows.push({ from: label(s.type), to: label(k.type), what, text: 'Can pass ' + what + ' from “' + label(s.type) + '” to “' + label(k.type) + '”' });
      }
    }
    const strong = can.some((c) => /Run commands|Uninstall|Shizuku|Watch the screen/.test(c));
    return { can, flows, level: flows.length || strong ? 'review' : can.length ? 'note' : 'none' };
  }
  /* the editor opens on the outline on a phone (the canvas is too small there), on the canvas elsewhere; a saved choice wins */
  F.defaultTab = () => { try { const t = localStorage.getItem('flow.editorTab'); if (t) return t; } catch (e) { /* ignore */ } return 'canvas'; };
  Object.assign(F, { safety: { summarize } });
})();
