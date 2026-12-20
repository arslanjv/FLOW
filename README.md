<p align="center">
  <img src="docs/img/banner.svg" alt="Flow: automation that lives on your phone" width="100%">
</p>

<p align="center">
  <b>Build automations on your Android phone, with no account and no cloud.</b><br>
  A visual workflow editor, a small scripting language, 26 kinds of trigger and more than 200 steps, all running on the device.
</p>

<p align="center">
  <img alt="Android 6.0+" src="https://img.shields.io/badge/Android-6.0%2B-3ddc84?style=flat-square">
  <img alt="Offline first" src="https://img.shields.io/badge/works-offline-f5a742?style=flat-square">
  <img alt="No Gradle" src="https://img.shields.io/badge/build-no%20Gradle-555?style=flat-square">
  <img alt="Tests" src="https://img.shields.io/badge/tests-247%20passing-2ea44f?style=flat-square">
</p>

<p align="center">
  <a href="#see-it">See it</a> &middot;
  <a href="#how-it-works">How it works</a> &middot;
  <a href="#what-is-inside">What is inside</a> &middot;
  <a href="#install">Install</a> &middot;
  <a href="#build-it-yourself">Build</a> &middot;
  <a href="#project-layout">Layout</a>
</p>

---

## See it

<p align="center">
  <img src="docs/img/screen-workflows.svg" width="19%" alt="Your workflows">
  <img src="docs/img/screen-editor.svg" width="19%" alt="Build on a canvas">
  <img src="docs/img/screen-step.svg" width="19%" alt="Simple step forms">
  <img src="docs/img/screen-runs.svg" width="19%" alt="Every run, searchable">
  <img src="docs/img/screen-settings.svg" width="19%" alt="Settings">
</p>

## How it works

<p align="center">
  <img src="docs/img/how-it-works.svg" alt="Trigger, Only when, Steps, Result" width="100%">
</p>

A **workflow** is one trigger followed by steps. Build it on a canvas, in an outline, or as text. All three views are the same workflow.

```
workflow "Charge reminder" {
    every 10 minutes
    only(from: "22:00", to: "07:00", charging: "no", screen: "off")
    set level = phone.battery.level
    if level < 30 {
        notify { title: "Plug in your phone" message: "Battery is ${level}%" }
    }
}
```

## Why Flow

<table>
<tr>
<td width="33%"><b>Private by design</b><br>Everything runs on the phone. No account, no cloud, no tracking. Secrets are encrypted by Android Keystore and used by name only.</td>
<td width="33%"><b>Three ways to build</b><br>Drag steps on a canvas, edit an outline, or write FlowScript. All three show the same workflow.</td>
<td width="33%"><b>Made for a real phone</b><br>Reacts to texts, calls, notifications, charging, Wi-Fi, places and more, and keeps going with the app closed.</td>
</tr>
</table>

## What is inside

| Area | What you get |
|---|---|
| **Triggers** | Schedules and cron, texts, calls, notifications from any app, charger, Wi-Fi, headphones, screen, shaking, places, home-screen buttons and widgets, new email, Slack, Discord, Telegram, RSS, website changes, a web address on the phone (webhook), the phone restarting, another workflow calling or failing |
| **Only when** | Time of day, weekdays, charging, battery level, Wi-Fi name, screen state, Do Not Disturb, headphones, a certain app open, a saved value. Match all or any |
| **Steps** | Decide, repeat, handle errors, wait or pause for days, lists, text, JSON, CSV, XML, Markdown, saved values, Tables, web requests, messages, Google (Gmail, Sheets, Calendar, Drive), Microsoft, Notion, GitHub and many more services, AI models, and phone controls |
| **Accounts** | Sign in to Google or Microsoft once in your browser (OAuth with PKCE). Tokens are encrypted and renewed by Flow and never reach a workflow or log |
| **Secrets** | Encrypted by Android Keystore, used by name only |
| **AI helpers** | A built-in MCP server lets an AI app list, write and run workflows within limits you set. It sees secret names, never values |
| **Import** | Workflow files, n8n exports (simple nodes) and curl commands |
| **Diagnostics** | A one-tap problem report with masked secrets, plus a native crash log |
| **Widgets** | Three home-screen widget types with eight colour themes |

The full, current list is in the app under **Settings → Help and about → What Flow can do**.

## Install

1. Download the latest APK from the **Releases** page of this repository.
2. Open it on your phone and allow installing from that source.
3. Each release is signed with the same key, so a new version installs over the old one and keeps your workflows.

Flow needs Android 6.0 or newer. For triggers to keep working with the app closed, allow **Settings → Background and battery** (unrestricted battery, keep running).

## Build it yourself

No Gradle or Android Studio. The build is one shell script using the plain Android command-line tools.

```sh
# Needs: JDK, aapt, zipalign, apksigner, dalvik-exchange, android-23.jar
# (see the top of build.sh for the exact paths)
VERSION_CODE=1 VERSION_NAME=1.0.0 ./build.sh
```

Create your own signing key once with `keytool` and keep it. Use the same key and a higher `VERSION_CODE` for each build so that a new version installs over the old one.

Run the tests (Node 20+):

```sh
node --test tests/*.test.js
```

## Project layout

| Path | What it holds |
|---|---|
| `assets/www/` | The app screens (plain JavaScript and CSS in a WebView), the FlowScript compiler, the engine and all steps |
| `src/app/flow/` | Android code: background runtime, alarms, SMS, notifications, widgets, OAuth, secrets, webhook server |
| `res/` | Android resources and the widget layouts |
| `tests/` | Unit tests for the engine, compiler, steps and runtime |
| `tools/` | Browser-based UI checks and the script that makes the images in this README |
| `docs/img/` | The images used in this README |

## Status

The engine, compiler, steps and screens are covered by automated tests and browser checks. Some Android-only features, such as background wake-ups after a pause, the phone-restarted trigger and signing in to Google or Microsoft, have been built and compiled but are still being confirmed on real phones. Android can also stop background apps on some phones whatever Flow does; see **Background and battery** in the app.

## Licence

Copyright (c) 2026 arslanjv. All rights reserved. The source is published so that you can read it. It is **not** open source: you may not copy, modify, redistribute or sell it without written permission. See [LICENSE](LICENSE). The local AI engine in `assets/www/vendor/` is the open-source [wllama](https://github.com/ngxson/wllama) build.
