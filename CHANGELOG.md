# Changelog

Newest first. Items marked *(phone untested)* are built and covered by automated tests but not yet confirmed on a real phone.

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
