#!/usr/bin/env python3
"""Builds docs/img/*.svg for the README. Usage: python3 tools/make-readme-art.py <screenshot-dir>
Screenshots come from `node tools/ui-readme-shots.js <dir>`. Output is plain SVG (screens embedded as small JPEG data URIs)."""
import base64, io, os, sys
from PIL import Image
shots = sys.argv[1]; out = os.path.join(os.path.dirname(__file__), '..', 'docs', 'img'); os.makedirs(out, exist_ok=True)
BG, PANEL, LINE, TXT, MUTED, AMBER = '#0f1319', '#171c24', '#2a313c', '#eef1f5', '#97a1b0', '#f5a742'
FONT = "font-family=\"-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif\""

def logo(x, y, s=1.0):
    # three rounded nodes joined by a curve: trigger -> step -> step
    return f'''<g transform="translate({x},{y}) scale({s})">
<path d="M28 28 C 28 70, 92 40, 92 84 S 28 100, 28 140" fill="none" stroke="{AMBER}" stroke-width="7" stroke-linecap="round"/>
<rect x="6" y="8" width="44" height="40" rx="12" fill="{AMBER}"/><rect x="70" y="64" width="44" height="40" rx="12" fill="#3a4250" stroke="{AMBER}" stroke-width="4"/>
<rect x="6" y="120" width="44" height="40" rx="12" fill="#3a4250" stroke="{AMBER}" stroke-width="4"/>
<path d="M22 20 L36 28 L22 36 Z" fill="{BG}"/></g>'''

def banner():
    chips = ['Triggers', 'Steps', 'FlowScript', 'Works offline', 'AI-ready (MCP)']
    cx, parts = 330, []
    for c in chips:
        w = 26 + 9.2 * len(c)
        parts.append(f'<rect x="{cx}" y="214" width="{w:.0f}" height="34" rx="17" fill="{PANEL}" stroke="{LINE}"/><text x="{cx + w/2:.0f}" y="236" text-anchor="middle" font-size="15" fill="{TXT}" {FONT}>{c}</text>')
        cx += w + 12
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300" viewBox="0 0 1200 300" role="img" aria-label="Flow: workflow automation for Android">
<rect width="1200" height="300" rx="24" fill="{BG}"/><rect x="1" y="1" width="1198" height="298" rx="23" fill="none" stroke="{LINE}"/>
{logo(120, 70, 1.05)}
<text x="330" y="125" font-size="78" font-weight="800" fill="{TXT}" {FONT}>Flow</text>
<text x="334" y="172" font-size="26" fill="{MUTED}" {FONT}>Automation that lives on your phone. No account. No cloud.</text>
{''.join(parts)}
</svg>'''
    open(os.path.join(out, 'banner.svg'), 'w').write(svg)

def box(x, y, w, h, title, lines, hi=False):
    t = ''.join(f'<text x="{x+18}" y="{y+58+i*22}" font-size="15" fill="{MUTED}" {FONT}>{l}</text>' for i, l in enumerate(lines))
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="16" fill="{PANEL}" stroke="{AMBER if hi else LINE}" stroke-width="{2 if hi else 1}"/><text x="{x+18}" y="{y+32}" font-size="19" font-weight="700" fill="{TXT}" {FONT}>{title}</text>{t}'

def diagram():
    W, H = 1200, 360
    bx = [(30, 'Trigger', ['A time, a text, a notification,', 'a shake, a place, a button,', 'a web address, a workflow']),
          (330, 'Only when', ['Time of day, charger, Wi-Fi,', 'screen, Do Not Disturb,', 'headphones, a certain app']),
          (630, 'Steps', ['Decide, repeat, wait, pause', 'Messages, web, files, lists', 'Google, GitHub, AI, the phone']),
          (930, 'Result', ['Saved under a name,', 'used by the next step,', 'logged in Runs'])]
    s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="How Flow works"><rect width="{W}" height="{H}" rx="24" fill="{BG}"/><rect x="1" y="1" width="{W-2}" height="{H-2}" rx="23" fill="none" stroke="{LINE}"/>']
    for i, (x, t, l) in enumerate(bx):
        s.append(box(x, 50, 240, 150, t, l, hi=(i == 0)))
        if i < 3: s.append(f'<path d="M{x+248} 125 H{x+292}" stroke="{AMBER}" stroke-width="3" stroke-linecap="round"/><path d="M{x+284} 117 L{x+294} 125 L{x+284} 133" fill="none" stroke="{AMBER}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>')
    s.append(f'<rect x="30" y="236" width="1140" height="84" rx="16" fill="{PANEL}" stroke="{LINE}"/>')
    notes = [('Runs on the phone', 'Everything stays on the device'), ('Secrets stay secret', 'Encrypted, shown by name only'), ('Visual or code', 'Canvas, outline or text'), ('Open to AI helpers', 'MCP server, limits you set')]
    for i, (a, b) in enumerate(notes):
        x = 52 + i * 282
        s.append(f'<circle cx="{x+8}" cy="262" r="6" fill="{AMBER}"/><text x="{x+24}" y="268" font-size="17" font-weight="700" fill="{TXT}" {FONT}>{a}</text><text x="{x+24}" y="294" font-size="14" fill="{MUTED}" {FONT}>{b}</text>')
    s.append('</svg>')
    open(os.path.join(out, 'how-it-works.svg'), 'w').write(''.join(s))

def phone(png, name, caption):
    im = Image.open(os.path.join(shots, png)).convert('RGB'); buf = io.BytesIO(); im.save(buf, 'JPEG', quality=70, optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode()
    sw, sh = 252, 546; pad = 14; W, H = sw + pad * 2, sh + pad * 2 + 46
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="{caption}">
<defs><clipPath id="c"><rect x="{pad}" y="{pad}" width="{sw}" height="{sh}" rx="26"/></clipPath></defs>
<rect x="2" y="2" width="{W-4}" height="{sh+pad*2-4}" rx="38" fill="#05070a" stroke="#39414d" stroke-width="3"/>
<image x="{pad}" y="{pad}" width="{sw}" height="{sh}" preserveAspectRatio="xMidYMid slice" clip-path="url(#c)" xlink:href="data:image/jpeg;base64,{b64}" href="data:image/jpeg;base64,{b64}"/>
<text x="{W/2}" y="{H-14}" text-anchor="middle" font-size="16" font-weight="600" fill="#8b95a3" {FONT}>{caption}</text></svg>'''
    open(os.path.join(out, name), 'w').write(svg); print(name, len(svg) // 1024, 'KB')

banner(); diagram()
for png, name, cap in [('1-workflows.png', 'screen-workflows.svg', 'Your workflows'), ('2-editor.png', 'screen-editor.svg', 'Build on a canvas'), ('3-step.png', 'screen-step.svg', 'Simple step forms'), ('4-runs.png', 'screen-runs.svg', 'Every run, searchable'), ('5-settings.png', 'screen-settings.svg', 'Settings')]:
    phone(png, name, cap)
