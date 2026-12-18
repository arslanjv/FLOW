/* Turns a pasted curl command into the settings of an HTTP request step. Own code, no library. */
(function () {
  'use strict'; const F = globalThis.Flow = globalThis.Flow || {};
  function tokens(src) {
    const s = String(src).replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' '); const out = []; let cur = '', has = false, i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (ch === "'") { const j = s.indexOf("'", i + 1); if (j < 0) throw new Error('A quote is not closed.'); cur += s.slice(i + 1, j); has = true; i = j + 1; }
      else if (ch === '"') { i++; has = true; while (i < s.length && s[i] !== '"') { if (s[i] === '\\' && i + 1 < s.length && /["\\$`]/.test(s[i + 1])) { cur += s[i + 1]; i += 2; } else { cur += s[i]; i++; } } if (i >= s.length) throw new Error('A quote is not closed.'); i++; }
      else if (ch === '$' && s[i + 1] === "'") { const j = s.indexOf("'", i + 2); if (j < 0) throw new Error('A quote is not closed.'); cur += s.slice(i + 2, j).replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\'/g, "'").replace(/\\\\/g, '\\'); has = true; i = j + 1; }
      else if (ch === '\\' && i + 1 < s.length) { cur += s[i + 1]; has = true; i += 2; }
      else if (/\s/.test(ch)) { if (has) { out.push(cur); cur = ''; has = false; } i++; }
      else { cur += ch; has = true; i++; }
    }
    if (has) out.push(cur); return out;
  }
  F.curlImport = function (text) {
    const t = tokens(text); if (!t.length) throw new Error('Paste a curl command.');
    if (/^curl(\.exe)?$/i.test(t[0])) t.shift();
    let method = '', url = '', headers = {}, data = [], user = '', get = false, head = false; const warnings = [];
    const take = (i, name) => { if (i + 1 >= t.length) throw new Error(name + ' needs a value.'); return t[i + 1]; };
    for (let i = 0; i < t.length; i++) {
      const a = t[i]; let v;
      if (a === '-X' || a === '--request') { method = take(i, a).toUpperCase(); i++; }
      else if (/^-X./.test(a)) method = a.slice(2).toUpperCase();
      else if (a === '-H' || a === '--header') { v = take(i, a); i++; const k = v.indexOf(':'); if (k > 0) headers[v.slice(0, k).trim()] = v.slice(k + 1).trim(); }
      else if (['-d', '--data', '--data-raw', '--data-binary', '--data-ascii'].includes(a)) { data.push(take(i, a)); i++; }
      else if (a === '--data-urlencode') { v = take(i, a); i++; const k = v.indexOf('='); data.push(k >= 0 ? v.slice(0, k + 1) + encodeURIComponent(v.slice(k + 1)) : encodeURIComponent(v)); }
      else if (a === '--json') { data.push(take(i, a)); i++; headers['Content-Type'] = headers['Content-Type'] || 'application/json'; headers.Accept = headers.Accept || 'application/json'; }
      else if (a === '-u' || a === '--user') { user = take(i, a); i++; }
      else if (a === '--url') { url = take(i, a); i++; }
      else if (a === '-A' || a === '--user-agent') { headers['User-Agent'] = take(i, a); i++; }
      else if (a === '-e' || a === '--referer') { headers.Referer = take(i, a); i++; }
      else if (a === '-b' || a === '--cookie') { headers.Cookie = take(i, a); i++; }
      else if (a === '-G' || a === '--get') get = true;
      else if (a === '-I' || a === '--head') head = true;
      else if (a === '-F' || a === '--form' || a === '--form-string') { warnings.push('Form uploads (-F) are not supported; that part was skipped.'); i++; }
      else if (a === '-T' || a === '--upload-file') { warnings.push('File upload (-T) is not supported.'); i++; }
      else if (['-o', '--output', '-w', '--write-out', '--cacert', '--cert', '--key', '-x', '--proxy', '--connect-timeout', '-m', '--max-time', '--retry', '-K', '--config', '--resolve', '-c', '--cookie-jar'].includes(a)) { warnings.push(a + ' was ignored.'); i++; }
      else if (['-k', '--insecure'].includes(a)) warnings.push('-k (skip certificate check) is ignored: Flow always checks certificates.');
      else if (['-L', '--location', '-s', '--silent', '-S', '--show-error', '-v', '--verbose', '-i', '--include', '--compressed', '-f', '--fail', '-g', '--globoff', '--http1.1', '--http2', '-N', '--no-buffer'].includes(a)) { /* no effect here */ }
      else if (a.startsWith('-')) warnings.push(a + ' was ignored.');
      else if (!url) url = a;
    }
    if (!url) throw new Error('No address (URL) found in the command.');
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    const cfg = {}; let body = data.join('&');
    if (get && body) { url += (url.includes('?') ? '&' : '?') + body; body = ''; }
    cfg.method = head ? 'HEAD' : (method || (body ? 'POST' : 'GET'));
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(cfg.method)) { warnings.push('Method ' + cfg.method + ' is not supported; GET was used.'); cfg.method = 'GET'; }
    cfg.url = url;
    // sign-in
    const authKey = Object.keys(headers).find((k) => k.toLowerCase() === 'authorization');
    if (user) { const k = user.indexOf(':'); cfg.auth = 'basic'; cfg.user = k < 0 ? user : user.slice(0, k); cfg.password = k < 0 ? '' : user.slice(k + 1); warnings.push('The password is in plain text in this step. Store it in Settings → Secrets and use secret("name") instead.'); }
    else if (authKey && /^bearer\s+/i.test(headers[authKey])) { cfg.auth = 'bearer'; cfg.token = headers[authKey].replace(/^bearer\s+/i, ''); delete headers[authKey]; warnings.push('The token is in plain text in this step. Store it in Settings → Secrets and use secret("name") instead.'); }
    if (Object.keys(headers).length) cfg.headers = headers;
    if (body) {
      const ct = Object.keys(headers).find((k) => k.toLowerCase() === 'content-type');
      if (ct && /json/i.test(headers[ct])) { try { cfg.body = JSON.parse(body); } catch (e) { cfg.body = body; warnings.push('The body is not valid JSON; it was kept as text.'); } }
      else { cfg.body = body; if (!ct && /^[^=&]+=[^&]*(&[^=&]+=[^&]*)*$/.test(body)) { cfg.headers = Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, cfg.headers || {}); } }
    }
    return { config: cfg, warnings };
  };
})();
