#!/usr/bin/env python3
"""Draws Scudo's dot art and writes web/art.js. Needs numpy, pillow, and fonttools with brotli.
Each picture is a grid of letters: k ink, h highlight, y accent, p second tone, . empty.
The 3D pieces are real shapes, lit from the upper left, then dithered down to dots."""
import io, json, math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16 + 1 / 32
S = 12  # drawing scale for flat shapes

def mask(w, h, draw):
    im = Image.new('L', (w * S, h * S)); draw(ImageDraw.Draw(im), lambda pts: [(x * S, y * S) for x, y in pts])
    return np.asarray(im.resize((w, h), Image.BOX)) > 115

def rows(g): return [''.join(r) for r in g]

def horse():
    w, h = 58, 42
    def body(d, p):
        for poly in ([(9, 15), (34, 15), (41, 14), (41, 27), (9, 27)],                          # body
                     [(29, 17), (34, 5), (39, 2), (45, 4), (43, 11), (41, 20)],                 # neck
                     [(37, 2), (45, 2), (56, 9), (56, 13), (53, 14), (46, 12), (40, 12)],       # head
                     [(38, 3), (39, -1), (43, 3)],                                              # ear
                     [(10, 15), (5, 16), (2, 21), (2, 29), (6, 29), (6, 22), (10, 20)],         # tail
                     [(10, 26), (16, 26), (15, 36), (11, 36)], [(18, 26), (23, 26), (22, 36), (18, 36)],
                     [(30, 26), (35, 26), (34, 36), (30, 36)], [(36, 26), (41, 26), (41, 36), (37, 36)],
                     [(5, 35), (47, 35), (47, 38), (5, 38)]): d.polygon(p(poly), fill=255)
        for x in (12, 40): d.ellipse(p([(x - 4, 34), (x + 4, 42)]), fill=255)
    m = mask(w, h, body); g = np.full((h, w), '.', '<U1'); g[m] = 'k'
    for x in range(w):                       # light falls from above: solid, then checkered, then ink
        depth = 99
        for y in range(h):
            if not m[y, x]: depth = 0; continue
            depth += 1
            if y < 27 and (depth <= 2 or (depth <= 5 and (x + y) % 2 == 0)): g[y, x] = 'h'
    for y in range(34, 42):
        for x in range(w):
            for cx in (12, 40):
                r = math.hypot(x + .5 - cx, y + .5 - 38)
                if r < 4.1: g[y, x] = 'k'
                if r < 1.5: g[y, x] = 'h'
    g[35, 5:47] = [('h' if x % 2 else 'k') for x in range(42)]
    for x in range(18, 30): g[19, x] = g[25, x] = 'p'      # the hatch
    for y in range(19, 26): g[y, 18] = g[y, 29] = 'p'
    for x in range(19, 29): g[20:25, x] = 'k'
    for x in (21, 26): g[22, x] = g[22, x + 1] = 'y'       # and what is inside it
    g[7, 45] = g[7, 46] = 'p'                               # eye
    return rows(g)

# --- 3D
def rot(p, ax, ay, az):
    for a, (i, j) in ((ax, (1, 2)), (ay, (0, 2)), (az, (0, 1))):
        c, s = math.cos(a), math.sin(a); q = p.copy(); q[..., i] = c * p[..., i] - s * p[..., j]; q[..., j] = s * p[..., i] + c * p[..., j]; p = q
    return p
L = lambda v: np.sqrt((v ** 2).sum(-1))
def box(p, c, b, r=.05): q = np.abs(p - np.array(c)) - (np.array(b) - r); return L(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - r
def torus(p, c, R, r): q = p - np.array(c); return np.sqrt((np.sqrt(q[..., 0] ** 2 + q[..., 1] ** 2) - R) ** 2 + q[..., 2] ** 2) - r
def capsule(p, a, b, r): a, b = np.array(a, float), np.array(b, float); t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1); return L(p - a - t[..., None] * (b - a)) - r
def disc(p, c, R, t): q = p - np.array(c); d = np.stack([np.sqrt(q[..., 0] ** 2 + q[..., 1] ** 2) - R, np.abs(q[..., 2]) - t], -1); return L(np.maximum(d, 0)) + np.minimum(d.max(-1), 0)

def render(w, h, sdf, view, scale, paint=None, light=(-.55, .75, .6), gain=1.0, bias=-.12):
    """sdf(p) -> distance. paint(p, normal, letters) may recolour what was hit."""
    y, x = np.mgrid[0:h, 0:w]
    o = np.stack([(x + .5 - w / 2) / scale, -(y + .5 - h / 2) / scale, np.full((h, w), 4.)], -1)
    f = lambda q: sdf(rot(q, *view))
    t = np.zeros((h, w))
    for _ in range(90): t += np.clip(f(o - np.stack([0 * t, 0 * t, t], -1)), -1, .4) * .8
    p = o - np.stack([0 * t, 0 * t, t], -1); hit = (np.abs(f(p)) < .03) & (t < 8)
    e = .01; n = np.stack([f(p + np.eye(3)[i] * e) - f(p - np.eye(3)[i] * e) for i in range(3)], -1); n /= np.maximum(L(n), 1e-6)[..., None]
    l = np.array(light) / np.linalg.norm(light); lit = np.clip((n @ l) * gain + bias, 0, 1)
    b = np.tile(BAYER, (h // 4 + 1, w // 4 + 1))[:h, :w]
    g = np.where(hit, np.where(lit > b, 'h', 'k'), '.')
    if paint: g = paint(rot(p, *view), n, g, hit)
    return rows(g)

def key():
    f = lambda p: np.minimum.reduce([torus(p, (-.95, 0, 0), .55, .23), capsule(p, (-.4, 0, 0), (1.5, 0, 0), .2), box(p, (1.4, -.42, 0), (.17, .36, .17)), box(p, (.85, -.36, 0), (.17, .3, .17))])
    return render(40, 28, f, (.1, .1, .42), 12, gain=1.15, bias=-.3)

def globe():
    f = lambda p: L(p) - 1
    def paint(p, n, g, hit):
        lat = np.arcsin(np.clip(p[..., 1], -1, 1)); lon = np.arctan2(p[..., 0], p[..., 2]); near = lambda a, k: np.abs((a / k + .5) % 1 - .5) * k
        line = (near(lat, math.pi / 4) < .05) | ((near(lon, math.pi / 4) * np.cos(lat)) < .05)
        g = np.where(hit & line, 'h', np.where(hit, 'k', '.'))
        hh, ww = g.shape
        for y in range(hh):                    # the cut
            for x in range(ww):
                d = (x - ww / 2 + .5) + (y - hh / 2 + .5) * .75
                if abs(d) < 3.9: g[y, x] = '.'
                if abs(d) < 1.15: g[y, x] = 'y'
        return g
    return render(38, 30, f, (0, 0, 0), 14.2, paint)

BUG = ['..y.....y..', '...y...y...', '....yyy....', 'y..yyyyy..y', '.yyyykyyyy.', '...yykyy...', '.yyyykyyyy.', 'y..yykyy..y', '...yykyy...', '.yy.yyy.yy.', 'y.........y']
def magnifier():
    f = lambda p: np.minimum.reduce([torus(p, (-.3, .3, 0), .92, .13), capsule(p, (.42, -.42, 0), (1.15, -1.15, 0), .2), disc(p, (-.3, .3, 0), .9, .02)])
    def paint(p, n, g, hit):
        glass = hit & (np.hypot(p[..., 0] + .3, p[..., 1] - .3) < .8); g = np.where(glass, 'k', g)
        ys, xs = np.nonzero(glass); cy, cx = int(round(ys.mean())), int(round(xs.mean()))
        for j, r in enumerate(BUG):
            for i, c in enumerate(r):
                if c != '.': g[cy - 5 + j, cx - 5 + i] = c
        return g
    return render(38, 30, f, (0, 0, 0), 11.6, paint, gain=1.1, bias=-.2)

def shield():
    def f(p):
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
        half = np.where(y > -.1, 1.0, np.sqrt(np.clip(1 - ((-.1 - np.minimum(y, -.1)) / 1.25) ** 2, 0, 1)))
        side = (x - half) * .7; top = y - (1.12 - .16 * np.clip(x, 0, 1)); dome = .26 - .16 * x ** 2
        return np.maximum.reduce([side, top, -y - 1.36, np.abs(z) - dome]) * .8
    def paint(p, n, g, hit):
        sx, y = p[..., 0], p[..., 1]; x = np.abs(sx); front = hit & (n[..., 2] > .35)
        h, w = g.shape; b = np.tile(BAYER, (h // 4 + 1, w // 4 + 1))[:h, :w]
        edge = np.minimum.reduce([1 - x, 1.12 - .16 * x - y, np.where(y > -.1, 9, (1 - np.sqrt(x ** 2 + ((y + .1) / 1.25) ** 2)))])
        light = np.clip((y - sx * .9 + .1) * .5, 0, .95)
        g = np.where(front, np.where((edge < .17) & (light + .2 > b), 'h', np.where((edge >= .24) & (light * .9 - .12 > b), 'h', 'k')), g)
        g = np.where(front & (edge > .17) & (edge < .24), 'k', g)
        q = np.abs(sx - .02)
        return np.where(front & ((np.hypot(q, y - .22) < .27) | ((q < .1 + .09 * np.clip(.1 - y, 0, 1)) & (y < .1) & (y > -.55))), 'y', g)
    return render(56, 62, f, (.05, .42, 0), 22.5, paint, light=(-.8, .55, .35), gain=1.25, bias=-.25)

def word(text, h=46):
    from fontTools.ttLib import TTFont
    from fontTools.varLib.instancer import instantiateVariableFont
    t = instantiateVariableFont(TTFont(os.path.join(WEB, 'fonts/hedvig.woff2')), {'opsz': 24}); t.flavor = None; b = io.BytesIO(); t.save(b); b.seek(0)
    im = Image.new('L', (4000, 900)); d = ImageDraw.Draw(im); x = 50; font = ImageFont.truetype(b, 640)
    for c in text: d.text((x, 0), c, font=font, fill=255); x += font.getlength(c) - 14
    im = im.crop(im.getbbox()); g = np.asarray(im.resize((round(im.width * h / im.height), h), Image.BOX)) > 105
    return rows(np.where(g, 'k', '.'))

ART = {'horse': horse(), 'key': key(), 'globe': globe(), 'magnifier': magnifier(), 'shield': shield(), 'word': word('Scudo')}
if __name__ == '__main__':
    with open(os.path.join(WEB, 'art.js'), 'w') as f: f.write("'use strict';\n// Made by web/tools/art.py. Do not edit by hand.\nconst ART = " + json.dumps(ART, separators=(',', ':')) + ';\n')
    print({k: (len(v[0]), len(v)) for k, v in ART.items()})
