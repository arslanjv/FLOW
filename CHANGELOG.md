# Changelog

Newest first. Items marked *(phone untested)* are built and covered by automated tests but not yet confirmed on a real phone.

## 1.38.0 (security)
- **Fixed: web requests could pass logins to another site on a redirect.** When a server redirected a request to a different site (different scheme, host or port), Flow re-sent the original headers there, including `Authorization`, cookies, API keys and any header that held a secret. Now those headers are dropped as soon as a redirect leaves the first site, and stay dropped even if it comes back. A request body that contains a secret is not re-sent to another site (the request stops with error H311). Redirects within the same site are unchanged.
- **Fixed: sign-in answers without a matching state value were accepted.** The browser's answer address must now carry the same state value that Flow generated for that sign-in; a missing, empty or different value is rejected. A wrong answer arriving at Flow's local listener no longer ends the wait.
- Entering only a sign-in code is now its own explicit option ("Enter the code instead") rather than something the address box also accepts.
- Build: `build.sh` now stops when any Java file fails to compile.
- Tests: 6 new tests that run the real redirect code against two local servers and check the sign-in answer rules.

## 1.37.0
- Clearer wording: removed text that spoke to an assistant, the "Try this step" confirmation now names the step and what it will do.
- Settings: shorter explanations on the busiest pages.
- Help and about rewritten to match the current app; FlowScript reference updated, with every example checked against the compiler.
- README with screenshots, diagram and build notes; the signing password is no longer written in `build.sh`.

## 1.36.0
- New trigger "Called by another workflow" with declared inputs (N-20).

## 1.35.0
- New steps: Read XML, Make XML, Markdown to HTML, HTML to Markdown.

## 1.34.0
- Trigger conditions: headphones, and "all of these / any one of these". *(phone untested)*

## 1.33.0
- Trigger conditions: screen state, Do Not Disturb, app open, saved value. *(phone untested)*
- In-app confirmation instead of the browser dialog.

## 1.32.0
- Calmer step form: short description, "More options", "Try it now".

## 1.31.0
- Import workflows from n8n JSON (simple nodes).

## 1.30.0
- "Phone has started" trigger. *(phone untested)*

## 1.29.0 and earlier
- Tables, curl import, Gmail steps, Google and Microsoft sign-in, widgets, pause and resume, run tags and search, problem report and native crash log, shared saved data, test one step. See `docs/PROGRESS.md`.
