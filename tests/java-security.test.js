// Runs the Java regression tests for the two security fixes (redirect credential forwarding, OAuth state).
// They compile the real src/app/flow/Http.java, RedirectPolicy.java and OAuthCallback.java on the JDK, with small stand-ins for
// org.json and Secrets (tests/java/stubs). This does NOT build the Android app; build.sh does that.
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path');
const root = path.join(__dirname, '..');
const hasJdk = spawnSync('javac', ['-version']).status === 0;
const out = hasJdk ? fs.mkdtempSync(path.join(os.tmpdir(), 'flow-java-')) : null;
const sh = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', cwd: root, timeout: 90000 });
const j = (...p) => path.join(root, ...p);

test('Java security tests compile', { skip: !hasJdk && 'no JDK on this machine' }, () => {
  const r = sh('javac', ['-nowarn', '-d', out,
    j('tests/java/stubs/org/json/JSONException.java'), j('tests/java/stubs/org/json/JSONObject.java'), j('tests/java/stubs/app/flow/Secrets.java'),
    j('src/app/flow/Http.java'), j('src/app/flow/RedirectPolicy.java'), j('src/app/flow/OAuthCallback.java'),
    j('tests/java/cases/HttpRedirectTest.java'), j('tests/java/cases/RedirectPolicyTest.java'), j('tests/java/cases/OAuthCallbackTest.java')]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
for (const name of ['RedirectPolicyTest', 'HttpRedirectTest', 'OAuthCallbackTest']) {
  test('Java: ' + name, { skip: !hasJdk && 'no JDK on this machine' }, () => {
    const r = sh('java', ['-cp', out, 'app.flow.' + name]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /\d+ checks, 0 failed/);
  });
}
// Wiring guard (not a behaviour test): the real OAuth/Http code must use the tested helpers and must not regain the old lenient check.
test('OAuth.java and Http.java use the tested helpers', () => {
  const oauth = fs.readFileSync(j('src/app/flow/OAuth.java'), 'utf8');
  const http = fs.readFileSync(j('src/app/flow/Http.java'), 'utf8');
  assert.ok(oauth.includes('OAuthCallback.codeFromCallback('), 'complete() must validate through OAuthCallback');
  assert.ok(!/state != null && !state\.equals/.test(oauth), 'the old "only check state when present" rule is back');
  assert.ok(oauth.includes('OAuthCallback.manualCode('), 'manual code flow must stay separate');
  assert.ok(http.includes('RedirectPolicy.isSensitiveHeader('), 'Http must drop sensitive headers off-site');
  assert.ok(http.includes('RedirectPolicy.sameOrigin('), 'Http must compare origins');
});
test('the manual code flow is its own action and UI section', () => {
  assert.ok(/case "oauth\.code"/.test(fs.readFileSync(j('src/app/flow/Device.java'), 'utf8')));
  const ui = fs.readFileSync(j('assets/www/js/ui-app.js'), 'utf8');
  assert.ok(ui.includes("action: 'oauth.code'") && ui.includes('Enter the code instead'));
});
