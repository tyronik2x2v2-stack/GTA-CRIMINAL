# Процедурная раскраска одежды для вариантов персонажа (бомж, полицейский, банды, медик).
# Работает в UV-пространстве по «карте позиций» меша в позе покоя (персонаж смотрит в +Z, правая рука в -X).
# Запуск: python3 tools/chars/skins.py <dump.json> <tex_dir_оригинала> <out_dir>
import sys
import os
import json
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(__file__))
from paintlib import *

DUMP, ORIG, OUT = sys.argv[1:4]
os.makedirs(OUT, exist_ok=True)
D = load_dump(DUMP)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
SZ = {'Wolf3D_Outfit_Top': 1024, 'Wolf3D_Outfit_Bottom': 1024, 'Wolf3D_Outfit_Footwear': 512, 'Wolf3D_Skin': 512}


# ---------- компоненты связности (для удаления бабочки/цветка) ----------
def components(m):
    P = np.array(m['pos']).reshape(-1, 3)
    I = np.array(m['idx']).reshape(-1, 3)
    key, rep = {}, np.zeros(len(P), int)
    for i, p in enumerate(np.round(P, 4)):
        rep[i] = key.setdefault(tuple(p), i)
    par = list(range(len(P)))

    def f(x):
        while par[x] != x:
            par[x] = par[par[x]]
            x = par[x]
        return x
    for t in I:
        a, b, c = rep[t]
        par[f(b)] = f(a)
        par[f(c)] = f(a)
    comp = np.array([f(rep[t[0]]) for t in I])
    ids, cnt = np.unique(comp, return_counts=True)
    order = [c for c, _ in sorted(zip(ids, cnt), key=lambda x: -x[1])]
    rank = {c: k for k, c in enumerate(order)}
    return np.array([rank[c] for c in comp]), P, I


# Разметка верха: 0 пиджак, 1 рубашка, 2/7 бабочка, 3 жилет, 4/16/17 цветок, 5/6 манжеты, прочее — пуговицы
TOPM = D['meshes']['Wolf3D_Outfit_Top']
TOP_COMP, TOP_P, TOP_I = components(TOPM)
BOT_COMP, _, _ = components(D['meshes']['Wolf3D_Outfit_Bottom'])


def raster_lab(name, labels=None):
    m = D['meshes'][name]
    size = SZ[name]
    pos, nor, mask = raster(m, size)
    lab = np.full((size, size), -1, int)
    if labels is not None:
        # растеризуем метку треугольника (ближайший треугольник = последний нарисованный)
        UV = np.array(m['uv']).reshape(-1, 2) * size
        I = np.array(m['idx']).reshape(-1, 3)
        img = Image.new('I', (size, size), -1)
        dr = ImageDraw.Draw(img)
        for t, l in zip(I, labels):
            dr.polygon([tuple(UV[k]) for k in t], fill=int(l), outline=int(l))
        lab = np.array(img, np.int32)
    return pos, nor, mask, lab


CACHE = {}


def geo(name):
    if name not in CACHE:
        labels = TOP_COMP if name == 'Wolf3D_Outfit_Top' else BOT_COMP if name == 'Wolf3D_Outfit_Bottom' else None
        pos, nor, mask, lab = raster_lab(name, labels)
        o = load_img(os.path.join(ORIG, name + '_base.png'), SZ[name])
        L = lum(o)
        detail = L - blur(L, 6)          # складки/строчки
        ao = blur(L, 18) - L.mean()        # крупная светотень оригинала
        CACHE[name] = dict(pos=pos, nor=nor, mask=mask, lab=lab, detail=detail, ao=ao)
    return CACHE[name]


def fabric(g, col, var=0.08, seed=0, weave=0.05, detail=1.0):
    p = g['pos']
    n1 = fbm(p, 6, 4, seed) - 0.5
    n2 = vnoise(p, 260, seed + 5) - 0.5
    c = np.broadcast_to(hexrgb(col), p.shape).copy() if isinstance(col, str) else col
    k = 1 + n1 * var * 2 + n2 * weave + g['detail'] * 1.4 * detail + g['ao'] * 0.35 * detail
    return c * k[..., None]


def decal(g, img, center, right, up, w, h, facing, thr=0.2):
    """Проекция RGBA-картинки на поверхность. center/right/up — в мировых координатах позы покоя."""
    p, n = g['pos'], g['nor']
    c = np.array(center, np.float32)
    r = np.array(right, np.float32)
    r /= np.linalg.norm(r)
    u = np.array(up, np.float32)
    u /= np.linalg.norm(u)
    d = p - c
    s = (d @ r) / w + 0.5
    t = 0.5 - (d @ u) / h
    face = n @ np.array(facing, np.float32)
    depth = np.abs(d @ np.cross(r, u))
    ok = (s >= 0) & (s < 1) & (t >= 0) & (t < 1) & (face > thr) & (depth < 0.12) & g['mask']
    a = np.array(img.convert('RGBA'), np.float32) / 255
    H, W = a.shape[:2]
    xi = np.clip((s * W).astype(int), 0, W - 1)
    yi = np.clip((t * H).astype(int), 0, H - 1)
    rgba = a[yi, xi]
    rgba[..., 3] *= ok
    return rgba


def apply(base, rgba, shade=True):
    a = rgba[..., 3:4]
    return base * (1 - a) + rgba[..., :3] * a


def text_img(txt, w, h, col='#ffffff', font=FONT, size=None, bg=None, stroke=0, stroke_col='#000'):
    im = Image.new('RGBA', (w, h), bg or (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    size = size or int(h * 0.8)
    f = ImageFont.truetype(font, size)
    bb = dr.textbbox((0, 0), txt, font=f, stroke_width=stroke)
    dr.text(((w - (bb[2] - bb[0])) / 2 - bb[0], (h - (bb[3] - bb[1])) / 2 - bb[1]), txt, font=f, fill=col, stroke_width=stroke, stroke_fill=stroke_col)
    return im


def badge_img():
    im = Image.new('RGBA', (128, 160), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    shield = [(64, 4), (122, 22), (116, 100), (64, 156), (12, 100), (6, 22)]
    dr.polygon(shield, fill=(196, 160, 60, 255), outline=(120, 90, 30, 255))
    dr.polygon([(64, 18), (108, 32), (104, 96), (64, 140), (24, 96), (20, 32)], fill=(222, 190, 90, 255))
    # звезда
    import math
    pts = []
    for k in range(10):
        r = 34 if k % 2 == 0 else 14
        a = -math.pi / 2 + k * math.pi / 5
        pts.append((64 + r * math.cos(a), 74 + r * math.sin(a)))
    dr.polygon(pts, fill=(160, 120, 40, 255))
    return im


def patch_img(top='ПОЛИЦИЯ', col=(30, 40, 70), txt_col=(235, 205, 110)):
    im = Image.new('RGBA', (140, 170), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    dr.rounded_rectangle((4, 4, 136, 166), 30, fill=(*col, 255), outline=(*txt_col, 255), width=6)
    dr.rectangle((20, 24, 120, 44), fill=(*txt_col, 255))
    dr.ellipse((40, 60, 100, 120), fill=(*txt_col, 255))
    dr.ellipse((50, 70, 90, 110), fill=(180, 30, 30, 255))
    return im


def cross_img(col=(200, 30, 30)):
    im = Image.new('RGBA', (100, 100), (255, 255, 255, 255))
    dr = ImageDraw.Draw(im)
    dr.rectangle((36, 10, 64, 90), fill=(*col, 255))
    dr.rectangle((10, 36, 90, 64), fill=(*col, 255))
    return im


def sleeve_axis(p):
    """Для рукавов (A-поза): единичный вектор «вверх-наружу» поперёк рукава."""
    sx = np.sign(p[..., 0])
    a = np.stack([0.28 * sx, -0.43 * np.ones_like(sx), np.zeros_like(sx)], -1)
    a /= np.linalg.norm(a, axis=-1, keepdims=True)
    perp = np.stack([-a[..., 1], a[..., 0], np.zeros_like(sx)], -1) * sx[..., None]
    perp[..., 1] = np.abs(perp[..., 1])
    return perp


def finish(name, img, g, tag):
    img = dilate(np.clip(img, 0, 1), g['mask'], 10)
    path = os.path.join(OUT, f'{tag}_{name}.png')
    save(img, path)
    return path


# ---------- удаление треугольников ----------
def top_keep(drop_comps=(2, 7, 4, 16, 17), cut_y=None, cut_back_y=None):
    keep = []
    cen = TOP_P[TOP_I].mean(1)
    for k, t in enumerate(TOP_I):
        c = TOP_COMP[k]
        if c in drop_comps:
            continue
        if c == 0 and cut_y is not None and cen[k, 1] < cut_y:
            continue
        if c == 0 and cut_back_y is not None and cen[k, 1] < cut_back_y and cen[k, 2] < 0.02:
            continue
        keep += [int(x) for x in t]
    return keep


# =====================================================================
def paint_skin(tag, stubble=0.0, dirt=0.0, seed=1):
    g = geo('Wolf3D_Skin')
    p = g['pos']
    o = load_img(os.path.join(ORIG, 'Wolf3D_Skin_base.png'), 512)
    img = o.copy()
    if stubble:
        # щетина: подбородок, челюсть, над губой, щёки снизу
        jaw = smoothstep(1.71, 1.66, p[..., 1]) * smoothstep(1.575, 1.61, p[..., 1]) * smoothstep(-0.02, 0.05, p[..., 2])
        lip = np.exp(-((p[..., 0] / 0.03) ** 2 + ((p[..., 1] - 1.657) / 0.009) ** 2)) * smoothstep(0.1, 0.12, p[..., 2])
        jaw = jaw * (1 - np.clip(lip * 1.3, 0, 1))
        speck = (vnoise(p, 900, seed) > 0.45).astype(np.float32) * 0.6 + 0.4
        amt = jaw * stubble * speck * (0.7 + 0.3 * fbm(p, 30, 2, seed))
        img = mix(img, hexrgb('#3a2c22'), amt * 0.75)
    if dirt:
        d = smoothstep(0.55, 0.75, fbm(p, 18, 4, seed + 3)) * dirt
        img = mix(img, img * hexrgb('#6b5a45') * 1.2, d)
    return finish('skin', img, g, tag)


def paint_bomzh():
    tag = 'bomzh'
    out = {}
    # ---- верх: рваное пальто ----
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    coat = fabric(g, '#5a5236', 0.25, 11, 0.09)
    coat = mix(coat, fabric(g, '#3f3a29', 0.2, 12), smoothstep(0.45, 0.7, fbm(p, 4, 3, 5)) * 0.5)
    # грязь снизу, у манжет, на локтях
    grime = smoothstep(1.0, 0.6, p[..., 1]) * 0.6 + smoothstep(0.33, 0.45, np.abs(p[..., 0])) * 0.5
    grime = np.clip(grime * fbm(p, 9, 4, 7) * 1.6, 0, 1)
    coat = mix(coat, hexrgb('#2a2418'), grime * 0.7)
    # пятна
    st = smoothstep(0.66, 0.7, fbm(p, 14, 4, 21))
    coat = mix(coat, coat * 0.55, st)
    ring = np.abs(fbm(p, 10, 3, 31) - 0.62) < 0.012
    coat = mix(coat, coat * 1.35, ring * 0.6)
    img = coat
    # заплатки (центр, нормаль-фасинг)
    patches = [((-0.13, 1.0, 0.13), (1, 0, 0), (0, 1, 0), 0.11, 0.09, (0, 0, 1), 'denim'),
               ((0.34, 1.2, -0.02), (0.55, 0.83, 0), (0, 0, -1), 0.09, 0.09, (0.6, -0.2, -0.75), 'plaid'),
               ((-0.12, 1.38, -0.13), (-1, 0, 0), (0, 1, 0), 0.12, 0.1, (0, 0, -1), 'plaid'),
               ((0.12, 0.85, -0.09), (-1, 0, 0), (0, 1, 0), 0.1, 0.12, (0, 0, -1), 'denim')]
    for c, r, u, w, h, f, kind in patches:
        pim = Image.new('RGBA', (100, 100), (0, 0, 0, 0))
        dr = ImageDraw.Draw(pim)
        if kind == 'denim':
            dr.polygon([(4, 8), (95, 3), (97, 92), (6, 96)], fill=(70, 84, 110, 255))
        else:
            dr.polygon([(3, 5), (96, 9), (92, 95), (8, 93)], fill=(120, 40, 35, 255))
            for k in range(0, 100, 20):
                dr.rectangle((k, 0, k + 6, 100), fill=(40, 30, 25, 255))
                dr.rectangle((0, k, 100, k + 6), fill=(40, 30, 25, 255))
        for k in range(6, 94, 10):  # стежки
            for (x0, y0, x1, y1) in ((k, 8, k + 5, 10), (k, 89, k + 5, 91), (8, k, 10, k + 5), (89, k, 91, k + 5)):
                dr.rectangle((x0, y0, x1, y1), fill=(200, 190, 160, 255))
        rg = decal(g, pim, c, r, u, w, h, f, 0.1)
        img = apply(img, rg)
    # дыры с бахромой
    holes = smoothstep(0.775, 0.79, fbm(p, 7, 4, 41)) * (lab == 0)
    edge = smoothstep(0.74, 0.775, fbm(p, 7, 4, 41)) * (1 - holes) * (lab == 0)
    img = mix(img, img * 0.6, edge)
    img = mix(img, hexrgb('#0d0b08'), holes)
    # рваный подол
    hem = smoothstep(0.86, 0.80, p[..., 1] + (fbm(p, 40, 2, 3) - 0.5) * 0.06) * (lab == 0)
    img = mix(img, hexrgb('#1a160f'), hem)
    # рубашка/свитер под пальто
    shirt = fabric(g, '#8d8670', 0.3, 51, 0.1)
    shirt = mix(shirt, hexrgb('#4b3f2c'), smoothstep(0.5, 0.75, fbm(p, 12, 4, 52)) * 0.7)
    img = np.where(((lab == 1) | (lab == 5) | (lab == 6))[..., None], shirt, img)
    sweater = fabric(g, '#5d2a26', 0.25, 61, 0.18)
    rib = (np.sin(p[..., 0] * 700) > 0).astype(np.float32) * 0.12
    sweater = sweater * (1 - rib[..., None])
    sweater = mix(sweater, hexrgb('#2a1714'), smoothstep(0.55, 0.75, fbm(p, 10, 4, 62)) * 0.6)
    img = np.where((lab == 3)[..., None], sweater, img)
    btn = (lab >= 8)
    img = np.where(btn[..., None], hexrgb('#2c2620') * (1 + g['detail'][..., None]), img)
    out['top'] = finish('top', img, g, tag)
    # ---- низ: штаны ----
    g = geo('Wolf3D_Outfit_Bottom')
    p, lab = g['pos'], g['lab']
    pants = fabric(g, '#4a4a46', 0.22, 71, 0.08)
    pants = mix(pants, hexrgb('#3a3226'), smoothstep(0.45, 0.75, fbm(p, 5, 4, 72)) * 0.6)
    mud = smoothstep(0.35, 0.1, p[..., 1]) * (0.6 + 0.6 * fbm(p, 20, 3, 73))
    pants = mix(pants, hexrgb('#3b2e1e'), np.clip(mud, 0, 1) * 0.85)
    knee = np.exp(-(((p[..., 1] - 0.52) / 0.07) ** 2)) * smoothstep(0.0, 0.08, p[..., 2])
    pants = mix(pants, pants * 0.55, knee * 0.8)
    # дыра на колене (правое) и заплатка (левое)
    kh = decal(g, Image.new('RGBA', (8, 8), (20, 15, 10, 255)), (-0.1, 0.52, 0.1), (1, 0, 0), (0, 1, 0), 0.07, 0.05, (0, 0, 1), 0.3)
    holemask = kh[..., 3] * smoothstep(0.35, 0.6, fbm(p, 60, 2, 74) + 0.15)
    pants = mix(pants, hexrgb('#120e0a'), holemask)
    pim = Image.new('RGBA', (60, 60), (88, 70, 50, 255))
    dr = ImageDraw.Draw(pim)
    for k in range(4, 56, 8):
        dr.rectangle((k, 3, k + 4, 5), fill=(210, 200, 170, 255))
        dr.rectangle((k, 55, k + 4, 57), fill=(210, 200, 170, 255))
    pants = apply(pants, decal(g, pim, (0.1, 0.58, 0.1), (1, 0, 0), (0, 1, 0), 0.08, 0.09, (0, 0, 1), 0.3))
    fray = smoothstep(0.14, 0.1, p[..., 1] + (fbm(p, 50, 2, 75) - 0.5) * 0.04)
    pants = mix(pants, hexrgb('#16120c'), fray)
    pants = np.where((lab >= 1)[..., None], fabric(g, '#3b2a1c', 0.3, 76), pants)  # верёвка/старый ремень
    out['bottom'] = finish('bottom', pants, g, tag)
    # ---- обувь ----
    out['shoes'] = paint_shoes(tag, '#2e241b', mud=0.9, scuff=0.6)
    out['skin'] = paint_skin(tag, stubble=1.0, dirt=0.5)
    return out


def paint_shoes(tag, col, mud=0.0, scuff=0.0, sole='#1a1a1a', accent=None, seed=81):
    g = geo('Wolf3D_Outfit_Footwear')
    p = g['pos'].copy()
    p[..., 0] = np.abs(p[..., 0])  # обе ступни делят UV
    g2 = dict(g, pos=p)
    sh = fabric(g2, col, 0.15, seed, 0.03)
    sole_m = smoothstep(0.03, 0.018, p[..., 1])
    sh = mix(sh, hexrgb(sole), sole_m)
    if accent:
        stripe = (np.abs(p[..., 1] - 0.05) < 0.012) & (p[..., 2] < 0.12)
        sh = mix(sh, hexrgb(accent), stripe.astype(np.float32))
    if scuff:
        sh = mix(sh, sh * 1.8, smoothstep(0.68, 0.75, fbm(p, 40, 3, seed + 1)) * scuff)
    if mud:
        m = smoothstep(0.07, 0.0, p[..., 1]) * fbm(p, 25, 3, seed + 2) * 1.5
        sh = mix(sh, hexrgb('#4a3a26'), np.clip(m, 0, 1) * mud)
    return finish('shoes', sh, g, tag)


def paint_cop():
    tag = 'cop'
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    navy = '#1f2a40'
    img = fabric(g, navy, 0.06, 101, 0.05)
    # погоны (плечи): полоса на верхе плеча
    shoulder = smoothstep(0.55, 0.85, n[..., 1]) * smoothstep(0.07, 0.1, np.abs(p[..., 0])) * smoothstep(0.24, 0.2, np.abs(p[..., 0])) * (lab == 0)
    img = mix(img, hexrgb('#141a29'), shoulder)
    # нашивки на рукавах
    for sx in (-1, 1):
        c = (sx * 0.255, 1.42, 0.0)
        img = apply(img, decal(g, patch_img(), c, (0, 0, sx), (0.25 * sx, 1, 0), 0.075, 0.09, (sx, 0.3, 0), 0.3))
    # жетон на левой груди, бейдж справа
    # надпись на спине
    # светоотражающая полоса по спине и груди
    refl = (np.abs(p[..., 1] - 1.2) < 0.012) & (lab == 0)
    img = mix(img, hexrgb('#b8c2c8'), refl.astype(np.float32) * 0.9)
    # рубашка голубая + галстук
    shirt = fabric(g, '#a9c0de', 0.05, 111, 0.04)
    tie = np.abs(p[..., 0]) < (0.016 + (1.5 - p[..., 1]) * 0.03)
    shirt = np.where((tie & (p[..., 2] > 0.05))[..., None], fabric(g, '#141821', 0.05, 112), shirt)
    img = np.where(((lab == 1) | (lab == 3) | (lab == 5) | (lab == 6))[..., None], shirt, img)
    img = np.where((lab >= 8)[..., None], hexrgb('#c9b062') * (1 + g['detail'][..., None] * 2), img)
    out['top'] = finish('top', img, g, tag)
    # низ: тёмно-синие брюки с красным кантом
    g = geo('Wolf3D_Outfit_Bottom')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, '#1a2336', 0.06, 121, 0.05)
    side = (np.sign(p[..., 0]) * n[..., 0] > 0.9) & (np.abs(p[..., 0]) > 0.1)
    img = mix(img, hexrgb('#b01c1c'), side.astype(np.float32))
    belt = fabric(g, '#0e0e10', 0.05, 122)
    img = np.where((lab == 1)[..., None] | ((lab >= 3)[..., None]), belt, img)
    img = np.where((lab == 2)[..., None], hexrgb('#c8ccd0') * (1 + g['detail'][..., None]), img)
    out['bottom'] = finish('bottom', img, g, tag)
    out['shoes'] = paint_shoes(tag, '#111113', scuff=0.15)
    out['skin'] = paint_skin(tag, stubble=0.25)
    return out


def paint_gang(tag, col, col2, label, pants_col='#1c1c1e'):
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, col, 0.08, 131, 0.07, detail=0.8)
    # две белые полосы вдоль рукавов
    arm = np.abs(p[..., 0]) > 0.2
    perp = sleeve_axis(p)
    d = (n * perp).sum(-1)
    s1 = (d > 0.965) | ((d > 0.86) & (d < 0.92))
    img = mix(img, hexrgb(col2), (s1 & arm).astype(np.float32))
    # боковые полосы на корпусе
    side = (np.abs(n[..., 0]) > 0.92) & ~arm
    img = mix(img, hexrgb(col2), side.astype(np.float32))
    # молния по центру спереди + манжеты-резинки + низ
    zip_ = (np.abs(p[..., 0]) < 0.006) & (p[..., 2] > 0.05)
    img = mix(img, hexrgb('#b5b5b5'), zip_.astype(np.float32))
    cuff = smoothstep(0.37, 0.4, np.abs(p[..., 0])) * (lab == 0)
    img = mix(img, img * 0.7, cuff)
    hem = smoothstep(0.98, 0.95, p[..., 1]) * (lab == 0)
    img = mix(img, img * 0.7, hem)
    # эмблема на спине
    # футболка под олимпийкой
    tee = fabric(g, '#e8e6e0', 0.05, 141, 0.05)
    img = np.where(((lab == 1) | (lab == 3) | (lab >= 8))[..., None], tee, img)
    img = np.where(((lab == 5) | (lab == 6))[..., None], fabric(g, col, 0.05, 142) * 0.7, img)
    out['top'] = finish('top', img, g, tag)
    # штаны: спортивные с лампасами
    g = geo('Wolf3D_Outfit_Bottom')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, pants_col, 0.08, 151, 0.06, detail=0.8)
    side = (np.sign(p[..., 0]) * n[..., 0] > 0.86) & (np.abs(p[..., 0]) > 0.09)
    img = mix(img, hexrgb(col2), side.astype(np.float32))
    img = np.where((lab >= 1)[..., None], fabric(g, pants_col, 0.05, 152) * 0.8, img)
    out['bottom'] = finish('bottom', img, g, tag)
    out['shoes'] = paint_shoes(tag, '#e9e9e6', sole='#f4f4f4', accent=col, scuff=0.2, seed=161)
    out['skin'] = paint_skin(tag, stubble=0.6, seed=7)
    return out


def paint_medic():
    tag = 'medic'
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, '#eef1f4', 0.04, 171, 0.04)
    # синие плечи/кокетка и светоотражающие полосы
    yoke = smoothstep(1.47, 1.48, p[..., 1]) * (lab == 0)
    img = mix(img, fabric(g, '#2a5ca8', 0.05, 172), yoke)
    for yy in (1.14, 1.0):
        band = (np.abs(p[..., 1] - yy) < 0.016) & (lab == 0) & (np.abs(p[..., 0]) < 0.25)
        img = mix(img, hexrgb('#c7cfd4'), band.astype(np.float32))
    arm_band = (np.abs(np.abs(p[..., 0]) - 0.33) < 0.014) & (lab == 0)
    img = mix(img, hexrgb('#c7cfd4'), arm_band.astype(np.float32))
    img = apply(img, decal(g, cross_img(), (0, 1.3, -0.13), (-1, 0, 0), (0, 1, 0), 0.12, 0.12, (0, 0, -1), 0.2))
    for sx in (-1, 1):
        img = apply(img, decal(g, cross_img(), (sx * 0.255, 1.42, 0.0), (0, 0, -sx), (0.25 * sx, 1, 0), 0.05, 0.05, (sx, 0.3, 0), 0.3))
    scrub = fabric(g, '#7fb3d9', 0.05, 181, 0.05)
    img = np.where(((lab == 1) | (lab == 3) | (lab >= 8) | (lab == 5) | (lab == 6))[..., None], scrub, img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, '#2a4f86', 0.06, 191, 0.05)
    band = (np.abs(p[..., 1] - 0.3) < 0.016)
    img = mix(img, hexrgb('#c7cfd4'), band.astype(np.float32))
    img = np.where((lab >= 1)[..., None], fabric(g, '#151515', 0.05, 192), img)
    out['bottom'] = finish('bottom', img, g, tag)
    out['shoes'] = paint_shoes(tag, '#1b1b1d', scuff=0.1, seed=201)
    out['skin'] = paint_skin(tag, stubble=0.0)
    return out


if __name__ == '__main__':
    which = sys.argv[4:] or ['bomzh', 'cop', 'gang_north', 'gang_south', 'medic']
    res = {}
    for w in which:
        if w == 'bomzh':
            res[w] = paint_bomzh(); res[w]['keep'] = top_keep(cut_back_y=0.9)
        elif w == 'cop':
            res[w] = paint_cop(); res[w]['keep'] = top_keep(cut_back_y=0.92)
        elif w == 'gang_north':
            res[w] = paint_gang('gang_north', '#1f6e35', '#f2f2f2', 'NORTH SIDE'); res[w]['keep'] = top_keep(cut_y=0.95)
        elif w == 'gang_south':
            res[w] = paint_gang('gang_south', '#5a2a86', '#f0d050', 'SOUTH SIDE', pants_col='#222026'); res[w]['keep'] = top_keep(cut_y=0.95)
        elif w == 'medic':
            res[w] = paint_medic(); res[w]['keep'] = top_keep(cut_y=0.95)
        kp = os.path.join(OUT, f'{w}_keep.json')
        json.dump(res[w].pop('keep'), open(kp, 'w'))
        res[w]['keep'] = kp
        print(w, res[w])
    json.dump(res, open(os.path.join(OUT, 'skins_' + '_'.join(which) + '.json'), 'w'))
