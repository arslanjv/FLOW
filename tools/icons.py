# Generates the launcher icon and the monochrome notification icon (original node-graph mark).
from PIL import Image, ImageDraw
import math, os
ROOT = os.path.join(os.path.dirname(__file__), '..', 'res')
BG, AMBER, INK = (15, 18, 22), (255, 180, 84), (230, 233, 238)

def bez(p0, p1, p2, p3, n=60):
    out = []
    for i in range(n + 1):
        t = i / n; u = 1 - t
        out.append((u**3*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t**3*p3[0], u**3*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t**3*p3[1]))
    return out

def mark(size, fg, accent, bg=None, round_bg=True):
    S = size * 4
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if bg:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22) if round_bg else 0, fill=bg + (255,))
    w = S * 0.07
    a = (S * .27, S * .30); b = (S * .73, S * .50); c = (S * .27, S * .72)
    for p, q, c1, c2 in ((a, b, (S*.5, S*.30), (S*.5, S*.50)), (b, c, (S*.5, S*.50), (S*.5, S*.72))):
        pts = bez(p, c1, c2, q)
        d.line(pts, fill=fg + (255,), width=int(w), joint='curve')
    r = S * .085
    for p in (a, c):
        d.ellipse([p[0]-r, p[1]-r, p[0]+r, p[1]+r], fill=fg + (255,))
    R = S * .115
    d.ellipse([b[0]-R, b[1]-R, b[0]+R, b[1]+R], fill=accent + (255,))
    return im.resize((size, size), Image.LANCZOS)

for dens, px in (('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)):
    mark(px, INK, AMBER, bg=BG).save(os.path.join(ROOT, 'mipmap-' + dens, 'ic_launcher.png'))
for dens, px in (('mdpi', 24), ('hdpi', 36), ('xhdpi', 48), ('xxhdpi', 72)):
    mark(px, (255, 255, 255), (255, 255, 255)).save(os.path.join(ROOT, 'drawable-' + dens, 'ic_stat.png'))
mark(512, INK, AMBER, bg=BG).save(os.path.join(os.path.dirname(__file__), 'icon-preview.png'))
print('icons ok')
