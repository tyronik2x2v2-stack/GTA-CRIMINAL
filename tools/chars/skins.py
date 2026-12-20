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
    """Бездомный: застиранное тёмное худи (капюшон — отдельный меш в игре), рваные шорты по колено,
    голые ноги с бинтами, ступни замотаны тряпками."""
    tag = 'bomzh'
    out = {}
    LEG = '#a3765a'
    # ---- верх: тёмно-синее худи ----
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    col = '#262b3d'
    img = fabric(g, col, 0.18, 211, 0.12, detail=0.8)
    img = np.where(((lab == 3) | (lab == 1) | (lab >= 8))[..., None], fabric(g, '#202433', 0.1, 212, 0.12, detail=0.2), img)
    fade = smoothstep(0.45, 0.8, fbm(p, 5, 3, 213))  # выцветшие пятна
    img = mix(img, img * 1.35, fade * 0.35)
    grime = np.clip((smoothstep(1.0, 0.85, p[..., 1]) * 0.5 + smoothstep(0.33, 0.42, np.abs(p[..., 0])) * 0.6) * fbm(p, 9, 4, 214) * 1.7, 0, 1)
    img = mix(img, hexrgb('#16140f'), grime * 0.6)
    st = smoothstep(0.68, 0.72, fbm(p, 14, 4, 215))
    img = mix(img, img * 0.6, st)
    cuff = smoothstep(0.37, 0.4, np.abs(p[..., 0])) * (lab == 0) + ((lab == 5) | (lab == 6))
    img = mix(img, img * 0.75, np.clip(cuff, 0, 1))
    holes = smoothstep(0.79, 0.8, fbm(p, 8, 4, 216)) * (lab == 0)
    img = mix(img, hexrgb('#0b0b0d'), holes)
    hem = smoothstep(0.9, 0.86, p[..., 1] + (fbm(p, 40, 2, 217) - 0.5) * 0.05)
    img = mix(img, hexrgb('#121318'), hem)
    out['top'] = finish('top', img, g, tag)
    # ---- низ: рваные шорты + голые голени с бинтами ----
    g = geo('Wolf3D_Outfit_Bottom')
    p, lab = g['pos'], g['lab']
    y = p[..., 1]
    shorts = fabric(g, '#3a3f4a', 0.25, 221, 0.1)
    shorts = mix(shorts, hexrgb('#24272e'), smoothstep(0.45, 0.75, fbm(p, 5, 4, 222)) * 0.6)
    shorts = mix(shorts, hexrgb('#2e281f'), np.clip(fbm(p, 12, 4, 223) * 1.6 - 0.6, 0, 1) * 0.6)
    # рваный край зубцами чуть выше колена
    ang = np.arctan2(p[..., 2], np.abs(p[..., 0]) - 0.1)
    zig = np.abs(((ang * 7 / np.pi) % 2) - 1) * 0.045 + (fbm(p, 30, 2, 224) - 0.5) * 0.02
    cut = 0.53 - zig
    leg = fabric(g, LEG, 0.18, 225, 0.02, detail=0.15)
    leg = mix(leg, hexrgb('#6b4a36'), smoothstep(0.5, 0.8, fbm(p, 10, 4, 226)) * 0.55)  # грязь
    leg = mix(leg, hexrgb('#5a3f2e'), smoothstep(0.2, 0.05, y) * 0.5)
    # бинты: на голени и у щиколотки
    band = lambda y0, y1: smoothstep(y0, y0 + 0.006, y) * smoothstep(y1, y1 - 0.006, y)
    wraps = np.clip(band(0.28, 0.38) + band(0.07, 0.13), 0, 1)
    gauze = mix(hexrgb('#b5ab92'), hexrgb('#7a6c55'), np.clip(fbm(p, 20, 3, 227), 0, 1)[..., None] * 0.8)
    gauze = gauze * (0.85 + 0.15 * (np.sin(y * 320 + p[..., 0] * 60) > 0))[..., None]
    leg = mix(leg, gauze, wraps)
    img = np.where((y < cut)[..., None], leg, shorts)
    edge = smoothstep(0.012, 0.0, np.abs(y - cut))
    img = mix(img, hexrgb('#15161a'), edge * 0.8)
    img = np.where((lab >= 1)[..., None], fabric(g, '#2a2620', 0.3, 228), img)
    out['bottom'] = finish('bottom', img, g, tag)
    # ---- ступни, обмотанные тряпками ----
    g = geo('Wolf3D_Outfit_Footwear')
    p = g['pos'].copy(); p[..., 0] = np.abs(p[..., 0])
    g2 = dict(g, pos=p)
    sk = fabric(g2, LEG, 0.2, 231, 0.02, detail=0.2)
    sk = mix(sk, hexrgb('#4a3424'), smoothstep(0.05, 0.0, p[..., 1]) * 0.85)
    sk = mix(sk, hexrgb('#5a3f2e'), np.clip(fbm(p, 14, 3, 234) * 1.5 - 0.4, 0, 1) * 0.6)
    wrap = mix(hexrgb('#7d7360'), hexrgb('#4a4034'), np.clip(fbm(p, 25, 3, 232), 0, 1)[..., None])
    wrap = wrap * (0.8 + 0.2 * (np.sin(p[..., 1] * 400 + p[..., 2] * 120) > 0))[..., None]
    m = smoothstep(0.5, 0.62, fbm(p, 9, 3, 233)) * smoothstep(0.02, 0.05, p[..., 1]) * 0.85
    sk = mix(sk, wrap, m)
    out['shoes'] = finish('shoes', sk, g, tag)
    out['skin'] = paint_skin(tag, stubble=1.0, dirt=0.6)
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


# =====================================================================
# Вторая партия: ФБР, армия, мафия, СМИ, мэрия, банда «Восточные», пожарный, гражданские
SHIRT_LAB = lambda lab: (lab == 1) | (lab == 5) | (lab == 6)


def tie_mask(p, y_end=1.1):
    ax = np.abs(p[..., 0])
    w = np.clip(0.01 + (1.5 - p[..., 1]) * 0.035, 0.01, 0.022)
    return (ax < w) & (p[..., 2] > 0.05) & (p[..., 1] > y_end + ax * 0.9) & (p[..., 1] < 1.53)


def camo(g, seed=0, cols=('#5d6239', '#3c4628', '#705c3c', '#26241c')):
    p = g['pos']
    img = fabric(g, cols[0], 0.05, seed, 0.06)
    for k, c in enumerate(cols[1:]):
        m = smoothstep(0.55 + k * 0.02, 0.57 + k * 0.02, fbm(p, 9 + k * 3, 3, seed + 10 * k + 1))
        img = mix(img, fabric(g, c, 0.05, seed + k + 3, 0.06), m)
    return img


def jeans(g, col='#3b5178', seed=0):
    p, n = g['pos'], g['nor']
    img = fabric(g, col, 0.1, seed, 0.12)
    tw = (np.sin((p[..., 0] + p[..., 1]) * 1400) > 0.3).astype(np.float32) * 0.06
    img = img * (1 + tw[..., None])
    fade = np.exp(-(((p[..., 1] - 0.55) / 0.12) ** 2)) * smoothstep(0.0, 0.08, p[..., 2]) + smoothstep(0.85, 0.95, p[..., 1]) * smoothstep(0.02, 0.1, p[..., 2]) * 0.6
    img = mix(img, img * 1.45 + 0.05, fade * 0.5)
    seam = (np.sign(p[..., 0]) * n[..., 0] > 0.9) & (np.abs(p[..., 0]) > 0.1)
    img = mix(img, hexrgb('#b8873a'), seam.astype(np.float32) * 0.12)
    return img


def belt_paint(g, img, belt='#121212', buckle='#c8ccd0'):
    lab = g['lab']
    img = np.where(((lab == 1) | (lab >= 3))[..., None], fabric(g, belt, 0.05, 900), img)
    return np.where((lab == 2)[..., None], hexrgb(buckle) * (1 + g['detail'][..., None]), img)


def paint_suit(tag, jacket, shirt, tie=None, vest=None, pants=None, shoes='#141414', stripe=None, btn='#151515', rough_shoes=False, stubble=0.2, seed=300):
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, jacket, 0.05, seed, 0.05)
    if stripe:  # тонкая полоска
        st = (np.abs(np.sin(p[..., 0] * 260)) > 0.985).astype(np.float32)
        img = mix(img, hexrgb(stripe), st * 0.35 * (lab == 0))
    sh = fabric(g, shirt, 0.04, seed + 1, 0.04)
    if tie:
        sh = np.where(tie_mask(p)[..., None], fabric(g, tie, 0.05, seed + 2) * (1 + 0.06 * (np.sin(p[..., 1] * 300 + p[..., 0] * 300) > 0)[..., None]), sh)
    img = np.where(SHIRT_LAB(lab)[..., None], sh, img)
    img = np.where((lab == 3)[..., None], fabric(g, vest, 0.05, seed + 3, 0.05) if vest else sh, img)
    img = np.where((lab >= 8)[..., None], (hexrgb(btn) if vest else sh) * (1 + g['detail'][..., None]), img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    p = g['pos']
    img = fabric(g, pants or jacket, 0.05, seed + 4, 0.05)
    if stripe:
        st = (np.abs(np.sin(p[..., 0] * 260)) > 0.985).astype(np.float32)
        img = mix(img, hexrgb(stripe), st * 0.35)
    img = belt_paint(g, img)
    out['bottom'] = finish('bottom', img, g, tag)
    out['shoes'] = paint_shoes(tag, shoes, scuff=0.05 if rough_shoes else 0.0, seed=seed + 5)
    out['skin'] = paint_skin(tag, stubble=stubble, seed=seed % 13)
    return out


def paint_fbi():
    tag = 'fbi'
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, '#18213a', 0.06, 401, 0.03, detail=0.8)
    # «нейлоновый» блик, резинка на манжетах и по низу
    img = img * (1 + 0.08 * smoothstep(0.6, 0.9, n[..., 1]))[..., None]
    cuff = smoothstep(0.37, 0.4, np.abs(p[..., 0])) * (lab == 0)
    img = mix(img, img * 0.7, cuff)
    hem = smoothstep(0.98, 0.95, p[..., 1]) * (lab == 0)
    img = mix(img, img * 0.7, hem)
    zip_ = (np.abs(p[..., 0]) < 0.005) & (p[..., 2] > 0.05) & (p[..., 1] < 1.3)
    img = mix(img, hexrgb('#555a60'), zip_.astype(np.float32))
    sh = fabric(g, '#eef0f2', 0.03, 402, 0.04)
    sh = np.where(tie_mask(p)[..., None], fabric(g, '#1b2238', 0.05, 403), sh)
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], sh, img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    img = belt_paint(g, fabric(g, '#1d1f25', 0.05, 404, 0.05))
    out['bottom'] = finish('bottom', img, g, tag)
    out['shoes'] = paint_shoes(tag, '#0e0e0f', seed=405)
    out['skin'] = paint_skin(tag, stubble=0.1, seed=5)
    return out


def paint_army():
    tag = 'army'
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = camo(g, 411)
    cuff = smoothstep(0.37, 0.4, np.abs(p[..., 0])) * (lab == 0)
    img = mix(img, img * 0.75, cuff)
    tee = fabric(g, '#4a4e32', 0.06, 412, 0.06)
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], tee, img)
    # шевроны (флажок-нашивка без символики) на рукавах
    for sx in (-1, 1):
        pim = Image.new('RGBA', (60, 80), (60, 66, 40, 255))
        dr = ImageDraw.Draw(pim)
        dr.rectangle((2, 2, 57, 77), outline=(200, 190, 140, 255), width=3)
        dr.polygon([(30, 14), (50, 40), (30, 66), (10, 40)], fill=(200, 190, 140, 255))
        img = apply(img, decal(g, pim, (sx * 0.255, 1.42, 0.0), (0, 0, sx), (0.25 * sx, 1, 0), 0.06, 0.08, (sx, 0.3, 0), 0.3))
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    p = g['pos']
    img = camo(g, 421)
    img = mix(img, img * 0.8, smoothstep(0.2, 0.15, p[..., 1]))  # заправлены в берцы
    img = belt_paint(g, img, '#2c2a1e', '#6a6a5a')
    out['bottom'] = finish('bottom', img, g, tag)
    out['shoes'] = paint_shoes(tag, '#1e1a16', mud=0.4, scuff=0.2, sole='#111111', seed=425)
    out['skin'] = paint_skin(tag, stubble=0.5, seed=11)
    return out


def paint_reporter():
    tag = 'reporter'
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    vest = fabric(g, '#bba57e', 0.08, 431, 0.1)
    shirt = fabric(g, '#9fc0e2', 0.04, 432, 0.05)
    arm = smoothstep(0.205, 0.225, np.abs(p[..., 0]))
    img = mix(vest, shirt, arm * (lab == 0))
    # окантовка проймы
    rim = (np.abs(np.abs(p[..., 0]) - 0.21) < 0.006) & (lab == 0)
    img = mix(img, hexrgb('#7a6a4c'), rim.astype(np.float32))
    # накладные карманы (симметрично)
    front = (p[..., 2] > 0.04) & (lab == 0)
    for (y0, y1, x0, x1) in ((1.0, 1.1, 0.04, 0.15), (1.27, 1.33, 0.05, 0.14)):
        ax = np.abs(p[..., 0])
        pk = front & (p[..., 1] > y0) & (p[..., 1] < y1) & (ax > x0) & (ax < x1)
        edge = pk & ((p[..., 1] - y0 < 0.006) | (y1 - p[..., 1] < 0.006) | (ax - x0 < 0.006) | (x1 - ax < 0.006))
        flap = pk & (y1 - p[..., 1] < 0.022)
        img = mix(img, img * 0.9, pk.astype(np.float32))
        img = mix(img, hexrgb('#8a7754'), (edge | (flap & (y1 - p[..., 1] > 0.018))).astype(np.float32))
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], shirt, img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    out['bottom'] = finish('bottom', belt_paint(g, jeans(g, '#3b5178', 433), '#5a3a22', '#b0a070'), g, tag)
    out['shoes'] = paint_shoes(tag, '#d8d4cc', sole='#f2f2f2', accent='#2a3f7a', scuff=0.3, seed=435)
    out['skin'] = paint_skin(tag, stubble=0.4, seed=3)
    return out


def paint_fire():
    tag = 'fire'
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, '#1d2533', 0.08, 441, 0.09)
    yoke = smoothstep(1.45, 1.47, p[..., 1]) * (lab == 0)
    img = mix(img, fabric(g, '#a38f62', 0.08, 442, 0.1), yoke)  # песочная кокетка

    def band(m, w=0.022):
        nonlocal img
        core = m & (lab == 0)
        img = mix(img, hexrgb('#d8dc4a'), core.astype(np.float32))
    for yy in (1.0, 1.16):
        y = np.abs(p[..., 1] - yy)
        m = (y < 0.024) & (np.abs(p[..., 0]) < 0.23) & (lab == 0)
        img = mix(img, hexrgb('#d8dc4a'), m.astype(np.float32))
        mid = (y < 0.008) & m
        img = mix(img, hexrgb('#c9d0d4'), mid.astype(np.float32))
    for xx in (0.3, 0.37):
        m = (np.abs(np.abs(p[..., 0]) - xx) < 0.016) & (lab == 0)
        img = mix(img, hexrgb('#d8dc4a'), m.astype(np.float32))
    zip_ = (np.abs(p[..., 0]) < 0.01) & (p[..., 2] > 0.05) & (lab == 0)
    img = mix(img, hexrgb('#11151c'), zip_.astype(np.float32))
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], fabric(g, '#2a2f38', 0.05, 443), img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    p = g['pos']
    img = fabric(g, '#1d2533', 0.08, 444, 0.09)
    for yy in (0.27, 0.4):
        m = np.abs(p[..., 1] - yy) < 0.02
        img = mix(img, hexrgb('#d8dc4a'), m.astype(np.float32))
        img = mix(img, hexrgb('#c9d0d4'), (np.abs(p[..., 1] - yy) < 0.007).astype(np.float32))
    img = belt_paint(g, img, '#1a1a1a', '#8a8a8a')
    out['bottom'] = finish('bottom', img, g, tag)
    out['shoes'] = paint_shoes(tag, '#141414', sole='#2a2a2a', accent='#d8dc4a', scuff=0.3, seed=446)
    out['skin'] = paint_skin(tag, stubble=0.3, seed=9)
    return out


def paint_hoodie(tag='civ_hoodie', col='#4a5560', seed=451):
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, col, 0.08, seed, 0.12, detail=0.7)
    img = np.where(((lab == 3) | (lab == 1) | (lab >= 8))[..., None], fabric(g, col, 0.06, seed + 1, 0.12, detail=0.15), img)
    cuff = smoothstep(0.37, 0.4, np.abs(p[..., 0])) * (lab == 0) + ((lab == 5) | (lab == 6))
    img = mix(img, img * 0.78 * (1 + 0.1 * (np.sin(p[..., 1] * 900) > 0))[..., None], np.clip(cuff, 0, 1))
    hem = smoothstep(0.99, 0.96, p[..., 1])
    img = mix(img, img * 0.78, hem)
    ax = np.abs(p[..., 0])
    cord = (np.abs(ax - 0.035) < 0.004) & (p[..., 1] > 1.36) & (p[..., 1] < 1.47) & (p[..., 2] > 0.05)
    img = mix(img, hexrgb('#e8e8e8'), cord.astype(np.float32))
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    out['bottom'] = finish('bottom', belt_paint(g, jeans(g, '#2f3d5c', seed + 2), '#2a2a2a', '#9a9a9a'), g, tag)
    out['shoes'] = paint_shoes(tag, '#2a2a2c', sole='#efefef', accent='#efefef', scuff=0.2, seed=seed + 3)
    out['skin'] = paint_skin(tag, stubble=0.7, seed=4)
    return out


def paint_worker():
    tag = 'civ_worker'
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    shirt = fabric(g, '#3b5f8c', 0.08, 461, 0.1)
    vest = fabric(g, '#f06a12', 0.06, 462, 0.1)
    arm = smoothstep(0.205, 0.225, np.abs(p[..., 0]))
    img = mix(vest, shirt, arm * (lab == 0))
    for yy in (1.02, 1.15):
        m = (np.abs(p[..., 1] - yy) < 0.016) & (np.abs(p[..., 0]) < 0.21) & (lab == 0)
        img = mix(img, hexrgb('#d4d8dc'), m.astype(np.float32))
    m = (np.abs(np.abs(p[..., 0]) - 0.075) < 0.016) & (p[..., 1] > 1.15) & (lab == 0)
    img = mix(img, hexrgb('#d4d8dc'), m.astype(np.float32))
    # грязь
    img = mix(img, img * 0.7, smoothstep(0.62, 0.72, fbm(p, 12, 3, 463)) * 0.6)
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], shirt * 0.95, img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    p = g['pos']
    img = fabric(g, '#2f4f7a', 0.1, 464, 0.12)
    img = mix(img, img * 0.65, smoothstep(0.6, 0.72, fbm(p, 10, 3, 465)) * 0.7)
    img = mix(img, img * 0.75, smoothstep(0.25, 0.1, p[..., 1]))
    img = belt_paint(g, img, '#2f4f7a', '#9aa0a6')
    out['bottom'] = finish('bottom', img, g, tag)
    out['shoes'] = paint_shoes(tag, '#5a3e22', mud=0.6, scuff=0.4, sole='#1a1a1a', seed=466)
    out['skin'] = paint_skin(tag, stubble=0.9, dirt=0.2, seed=6)
    return out


def paint_leather(tag='civ_leather', col='#17171a', seed=471):
    # кожаная куртка: тёмная кожа с бликами и складками, белая футболка, тёмные джинсы, ботинки
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, col, 0.04, seed, 0.02, detail=0.4)
    crease = smoothstep(0.55, 0.75, fbm(p, 22, 3, seed + 1))
    img = img * (1 + 0.35 * crease[..., None])
    sheen = np.clip(n[..., 1] * 0.5 + n[..., 2] * 0.3, 0, 1) ** 3
    img = img + 0.12 * sheen[..., None]
    # молния и карманы
    zip_ = (np.abs(p[..., 0] - 0.02) < 0.005) & (p[..., 2] > 0.05) & (np.abs(p[..., 0]) < 0.2)
    img = mix(img, hexrgb('#9a9ca0'), zip_.astype(np.float32))
    pk = (np.abs(np.abs(p[..., 0]) - 0.11) < 0.045) & (np.abs(p[..., 1] - 1.05) < 0.006) & (p[..., 2] > 0.05)
    img = mix(img, hexrgb('#5a5a5e'), pk.astype(np.float32))
    tee = fabric(g, '#ecebe6', 0.04, seed + 2, 0.05)
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], tee, img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    out['bottom'] = finish('bottom', belt_paint(g, jeans(g, '#22283a', seed + 3), '#1a1a1a', '#b0b4b8'), g, tag)
    out['shoes'] = paint_shoes(tag, '#1a1410', scuff=0.3, sole='#0e0e0e', seed=seed + 4)
    out['skin'] = paint_skin(tag, stubble=0.8, seed=9)
    return out


def paint_plaid(tag, c1, c2, c3='#f0ece0', pants='#2f3d5c', shoes='#4a3420', seed=481, dirt=0.0):
    # фланелевая рубашка в клетку поверх футболки, джинсы, ботинки
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    base = fabric(g, c1, 0.06, seed, 0.12, detail=0.6)
    u = (p[..., 0] + p[..., 2] * 0.3) * 38
    v = p[..., 1] * 38
    bx = (np.sin(u) > 0.2).astype(np.float32)
    by = (np.sin(v) > 0.2).astype(np.float32)
    img = mix(base, hexrgb(c2) * (0.9 + 0.1 * g['detail'][..., None]), np.clip(bx * by + 0.45 * (bx + by) * (1 - bx * by), 0, 1) * 0.85)
    thin = ((np.abs(np.sin(u * 2.0)) > 0.985) | (np.abs(np.sin(v * 2.0)) > 0.985)).astype(np.float32)
    img = mix(img, hexrgb(c3), thin * 0.6)
    if dirt:
        img = mix(img, img * 0.7, smoothstep(0.6, 0.72, fbm(p, 12, 3, seed + 5)) * dirt)
    btn = (np.abs(p[..., 0]) < 0.004) & (p[..., 2] > 0.05) & ((np.sin(p[..., 1] * 120) > 0.92))
    img = mix(img, hexrgb('#e8e2d2'), btn.astype(np.float32))
    tee = fabric(g, '#2a2a2c', 0.05, seed + 2, 0.05)
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], tee, img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    out['bottom'] = finish('bottom', belt_paint(g, jeans(g, pants, seed + 3), '#3a2a1a', '#a8a090'), g, tag)
    out['shoes'] = paint_shoes(tag, shoes, mud=dirt, scuff=0.35, sole='#1a1a1a', seed=seed + 4)
    out['skin'] = paint_skin(tag, stubble=0.7, seed=seed % 11)
    return out


# =====================================================================
# Третья партия (магазин одежды): бомбер + карго, олимпийка, джинсовка, поло + шорты,
# а также текстурные версии «Стиляги», «Летнего» и «В кожанке» (раньше — однотонная заливка).
def skin_tone():
    # тон кистей (материал Wolf3D_Body, baseColorFactor в линейном пространстве -> sRGB), чуть светлее
    lin = np.array([0.485, 0.227, 0.184], np.float32)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)
    return srgb * 1.04


def skin_fabric(g, seed=0):
    """Кожа на месте одежды (короткий рукав, шорты): тон лица + мягкая светотень"""
    p = g['pos']
    c = np.broadcast_to(skin_tone(), p.shape).copy()
    k = 1 + (fbm(p, 8, 3, seed) - 0.5) * 0.06 + g['detail'] * 0.4 + g['ao'] * 0.25
    return c * k[..., None]


def rib(g, img, m, k=0.75):
    p = g['pos']
    r = (1 + 0.1 * (np.sin(p[..., 1] * 900 + p[..., 0] * 300) > 0))[..., None]
    return mix(img, img * k * r, np.clip(m, 0, 1))


def cargo(g, col, seed=0):
    p, n = g['pos'], g['nor']
    img = fabric(g, col, 0.08, seed, 0.1, detail=1.2)
    ax = np.abs(p[..., 0])
    # боковые накладные карманы на бёдрах с клапанами
    side = np.sign(p[..., 0]) * n[..., 0] > 0.55
    pk = side & (p[..., 1] > 0.5) & (p[..., 1] < 0.68)
    img = mix(img, img * 0.82, pk.astype(np.float32))
    flap = side & (np.abs(p[..., 1] - 0.68) < 0.012)
    img = mix(img, img * 0.6, flap.astype(np.float32))
    edge = side & ((np.abs(p[..., 1] - 0.5) < 0.004) | (np.abs(p[..., 1] - 0.68) < 0.004))
    img = mix(img, hexrgb('#1a1a14'), edge.astype(np.float32) * 0.6)
    # строчка по шву и наколенники
    knee = (np.abs(p[..., 1] - 0.47) < 0.004) & (p[..., 2] > 0.02)
    img = mix(img, img * 0.7, knee.astype(np.float32))
    cuff = smoothstep(0.17, 0.12, p[..., 1])
    return rib(g, img, cuff, 0.8)


def paint_bomber(tag='civ_bomber', col='#3c4a36', lining='#e0781e', pants='#5a5446', seed=511):
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, col, 0.05, seed, 0.03, detail=1.3)
    # нейлоновый блеск и стёжка
    sheen = np.clip(n[..., 1] * 0.4 + n[..., 2] * 0.4, 0, 1) ** 2
    img = img + 0.06 * sheen[..., None]
    ax = np.abs(p[..., 0])
    cuff = smoothstep(0.37, 0.4, ax) * (lab == 0) + ((lab == 5) | (lab == 6))
    hem = smoothstep(0.99, 0.95, p[..., 1]) * (lab == 0)
    img = rib(g, img, np.clip(cuff + hem, 0, 1), 0.7)
    collar = (p[..., 1] > 1.47) & (lab == 0)
    img = rib(g, img, collar.astype(np.float32), 0.7)
    zip_ = (np.abs(p[..., 0]) < 0.005) & (p[..., 2] > 0.05)
    img = mix(img, hexrgb('#b8b8b0'), zip_.astype(np.float32))
    # карман на рукаве (molle) и оранжевая подкладка у ворота
    pocket = (p[..., 0] < -0.24) & (p[..., 0] > -0.31) & (np.abs(p[..., 1] - 1.38) < 0.03)
    img = mix(img, img * 0.75, pocket.astype(np.float32))
    zp = pocket & (np.abs(p[..., 1] - 1.405) < 0.004)
    img = mix(img, hexrgb('#b8b8b0'), zp.astype(np.float32))
    lin = (np.abs(ax - 0.012) < 0.006) & (p[..., 1] > 1.42) & (p[..., 2] > 0.05)
    img = mix(img, hexrgb(lining), lin.astype(np.float32))
    tee = fabric(g, '#1d1d20', 0.04, seed + 2, 0.05)
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], tee, img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    out['bottom'] = finish('bottom', belt_paint(g, cargo(g, pants, seed + 3), '#1a1a1a', '#5a5a5a'), g, tag)
    out['shoes'] = paint_shoes(tag, '#2a2218', scuff=0.25, sole='#3a2c1c', seed=seed + 4)
    out['skin'] = paint_skin(tag, stubble=0.5, seed=3)
    return out


def paint_trackjacket(tag='civ_trackjkt', col='#f2f2ee', col2='#1f3f8a', seed=521):
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, col, 0.04, seed, 0.04, detail=1.2)
    ax = np.abs(p[..., 0])
    # кокетка на плечах другого цвета + три полосы по рукаву
    yoke = (p[..., 1] > 1.42 - np.clip(ax - 0.15, 0, 1) * 0.6) & (lab == 0)
    img = mix(img, fabric(g, col2, 0.04, seed + 1, 0.04, detail=1.2), yoke.astype(np.float32))
    arm = ax > 0.2
    perp = sleeve_axis(p)
    d = (n * perp).sum(-1)
    stripes = ((d > 0.975) | ((d > 0.93) & (d < 0.95)) | ((d > 0.88) & (d < 0.9))) & arm
    img = mix(img, hexrgb('#d01e2a'), stripes.astype(np.float32))
    cuff = smoothstep(0.37, 0.4, ax) * (lab == 0) + ((lab == 5) | (lab == 6))
    hem = smoothstep(0.99, 0.95, p[..., 1]) * (lab == 0)
    img = rib(g, img, np.clip(cuff + hem, 0, 1), 0.85)
    zip_ = (np.abs(p[..., 0]) < 0.006) & (p[..., 2] > 0.05)
    img = mix(img, hexrgb('#30343a'), zip_.astype(np.float32))
    tee = fabric(g, '#1c1c1e', 0.04, seed + 2, 0.05)
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], tee, img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    out['bottom'] = finish('bottom', belt_paint(g, jeans(g, '#1f2533', seed + 3), '#1a1a1a', '#9a9a9a'), g, tag)
    out['shoes'] = paint_shoes(tag, '#f0f0ec', sole='#d01e2a', accent='#1f3f8a', scuff=0.1, seed=seed + 4)
    out['skin'] = paint_skin(tag, stubble=0.3, seed=5)
    return out


def paint_denim(tag='civ_denim', seed=531):
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = jeans(g, '#5274a6', seed)
    ax = np.abs(p[..., 0])
    # нагрудные карманы с клапанами, медные пуговицы, строчка
    pk = (np.abs(ax - 0.085) < 0.045) & (p[..., 1] > 1.24) & (p[..., 1] < 1.33) & (p[..., 2] > 0.05)
    img = mix(img, img * 0.88, pk.astype(np.float32))
    flap = (np.abs(ax - 0.085) < 0.045) & (np.abs(p[..., 1] - 1.33) < 0.012) & (p[..., 2] > 0.05)
    img = mix(img, img * 0.7, flap.astype(np.float32))
    yoke = (np.abs(p[..., 1] - 1.36) < 0.004) & (lab == 0)
    img = mix(img, hexrgb('#c9903a'), yoke.astype(np.float32) * 0.7)
    btn = (np.abs(p[..., 0] - 0.01) < 0.008) & (p[..., 2] > 0.06) & (np.abs(np.sin(p[..., 1] * 70)) > 0.97) & (p[..., 1] > 0.98)
    img = mix(img, hexrgb('#b07a3a') * 1.2, btn.astype(np.float32))
    cuff = smoothstep(0.37, 0.4, ax) * (lab == 0) + ((lab == 5) | (lab == 6))
    img = mix(img, img * 0.8, np.clip(cuff, 0, 1))
    hem = smoothstep(0.99, 0.95, p[..., 1]) * (lab == 0)
    img = mix(img, img * 0.82, hem)
    hood = fabric(g, '#7a7e86', 0.05, seed + 1, 0.1)
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], hood, img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    out['bottom'] = finish('bottom', belt_paint(g, fabric(g, '#1d1d20', 0.06, seed + 2, 0.08, detail=1.0), '#3a2a1a', '#b8b8b0'), g, tag)
    out['shoes'] = paint_shoes(tag, '#7a4a26', scuff=0.3, sole='#e8e0d0', seed=seed + 3)
    out['skin'] = paint_skin(tag, stubble=0.6, seed=2)
    return out


def paint_polo(tag='civ_polo', col='#1f6e6a', shorts='#d8c8a0', seed=541):
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, col, 0.04, seed, 0.12, detail=1.1)
    pique = (np.sin(p[..., 0] * 1500) * np.sin(p[..., 1] * 1500) > 0.3).astype(np.float32)
    img = img * (0.95 + 0.06 * pique)[..., None]
    ax = np.abs(p[..., 0])
    # короткий рукав: дальше — голая рука
    sleeve_end = 0.29
    img = rib(g, img, ((np.abs(ax - sleeve_end + 0.012) < 0.012) & (lab == 0)).astype(np.float32), 0.8)
    # воротник и планка с пуговицами
    collar = (p[..., 1] > 1.46) & (lab == 0)
    img = mix(img, img * 0.85 + 0.04, collar.astype(np.float32))
    placket = (ax < 0.014) & (p[..., 1] > 1.34) & (p[..., 2] > 0.05)
    img = mix(img, img * 0.85, placket.astype(np.float32))
    btn = (ax < 0.006) & (p[..., 2] > 0.06) & ((np.abs(p[..., 1] - 1.38) < 0.006) | (np.abs(p[..., 1] - 1.42) < 0.006))
    img = mix(img, hexrgb('#f0f0ea'), btn.astype(np.float32))
    logo = (np.abs(p[..., 0] + 0.09) < 0.012) & (np.abs(p[..., 1] - 1.36) < 0.01) & (p[..., 2] > 0.05)
    img = mix(img, hexrgb('#f0c040'), logo.astype(np.float32))
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], fabric(g, col, 0.04, seed + 1, 0.1), img)
    img = np.where(((ax > sleeve_end) & ((lab == 0) | (lab >= 8)) | (lab == 5) | (lab == 6))[..., None], skin_fabric(g, seed + 2), img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    p, lab = g['pos'], g['lab']
    sh = fabric(g, shorts, 0.06, seed + 3, 0.08, detail=1.1)
    sh = belt_paint(g, sh, '#3a2a1a', '#c8b07a')
    cut = 0.5 + (fbm(p, 40, 2, seed) - 0.5) * 0.004
    hemm = (np.abs(p[..., 1] - cut - 0.012) < 0.01)
    sh = mix(sh, sh * 0.8, hemm.astype(np.float32))
    img = np.where((p[..., 1] < cut)[..., None], skin_fabric(g, seed + 4), sh)
    # белые носки у щиколоток
    img = np.where((p[..., 1] < 0.17)[..., None], fabric(g, '#f2f2ee', 0.03, seed + 5, 0.1), img)
    out['bottom'] = finish('bottom', img, g, tag)
    out['shoes'] = paint_shoes(tag, '#f4f4f0', sole='#e0d8c8', accent='#1f6e6a', scuff=0.05, seed=seed + 6)
    out['skin'] = paint_skin(tag, stubble=0.2, seed=8)
    return out


def paint_summer(tag='civ_summer', seed=551):
    # льняная рубашка навыпуск с закатанными рукавами, бежевые чиносы, мокасины
    out = {}
    g = geo('Wolf3D_Outfit_Top')
    p, n, lab = g['pos'], g['nor'], g['lab']
    img = fabric(g, '#ece4d0', 0.06, seed, 0.14, detail=1.4)
    slub = (vnoise(p, 900, seed) > 0.8).astype(np.float32)
    img = img * (1 - 0.05 * slub)[..., None]
    ax = np.abs(p[..., 0])
    roll = (np.abs(ax - 0.33) < 0.02) & (lab == 0)
    img = mix(img, img * 0.88, roll.astype(np.float32))
    btn = (np.abs(p[..., 0]) < 0.006) & (p[..., 2] > 0.06) & (np.abs(np.sin(p[..., 1] * 80)) > 0.96) & (p[..., 1] < 1.38)
    img = mix(img, hexrgb('#a89878'), btn.astype(np.float32))
    img = np.where((SHIRT_LAB(lab) | (lab == 3) | (lab >= 8))[..., None], fabric(g, '#ece4d0', 0.05, seed + 1, 0.1), img)
    img = np.where(((ax > 0.345) & ((lab == 0) | (lab >= 8)) | (lab == 5) | (lab == 6))[..., None], skin_fabric(g, seed + 2), img)
    out['top'] = finish('top', img, g, tag)
    g = geo('Wolf3D_Outfit_Bottom')
    out['bottom'] = finish('bottom', belt_paint(g, fabric(g, '#a8916a', 0.05, seed + 3, 0.08, detail=1.2), '#5a3a20', '#c8b07a'), g, tag)
    out['shoes'] = paint_shoes(tag, '#6a4226', scuff=0.1, sole='#2a1c10', seed=seed + 4)
    out['skin'] = paint_skin(tag, stubble=0.4, seed=1)
    return out


PAINT2 = {
    'civ_leather': (lambda: paint_leather(), dict(cut_y=0.95)),
    'civ_street': (lambda: paint_hoodie('civ_street', '#4b5340', seed=491), dict(cut_y=0.95)),
    'civ_track': (lambda: paint_gang('civ_track', '#a61e22', '#f2f2f2', '', pants_col='#1c1c1e'), dict(cut_y=0.95)),
    'civ_biz': (lambda: paint_suit('civ_biz', '#3b3f47', '#e9eef5', tie='#7a1a1a', shoes='#1a1410', stubble=0.15, seed=331), dict(cut_back_y=0.86)),
    'civ_plaid': (lambda: paint_plaid('civ_plaid', '#7a1c1c', '#1a1a1c', seed=481, dirt=0.4), dict(cut_y=0.95)),
    'civ_flannel': (lambda: paint_plaid('civ_flannel', '#2c4a6e', '#c9d2dc', c3='#1a2a3a', pants='#c4b08a', shoes='#5a3a22', seed=501), dict(cut_y=0.95)),
    'fbi': (lambda: paint_fbi(), dict(cut_y=0.95)),
    'army': (lambda: paint_army(), dict(cut_y=0.95)),
    'mafia': (lambda: paint_suit('mafia', '#141416', '#f0f0ee', tie='#6a1418', vest='#18181b', stripe='#3a3a40', shoes='#060606', stubble=0.5, seed=301), dict(cut_back_y=0.86)),
    'reporter': (lambda: paint_reporter(), dict(cut_y=0.95)),
    'gov': (lambda: paint_suit('gov', '#5b5f66', '#f2f2f0', tie='#1f3f8a', shoes='#151515', stubble=0.1, seed=311), dict(cut_back_y=0.86)),
    'gang_east': (lambda: paint_gang('gang_east', '#e8861a', '#1a1a1a', 'EAST SIDE'), dict(cut_y=0.95)),
    'fire': (lambda: paint_fire(), dict(cut_y=0.9)),
    'civ_hoodie': (lambda: paint_hoodie(), dict(cut_y=0.95)),
    'civ_suit': (lambda: paint_suit('civ_suit', '#263248', '#c9daf0', pants='#b8a27a', shoes='#4a2e1a', stubble=0.3, seed=321), dict(cut_back_y=0.86)),
    'civ_sport': (lambda: paint_gang('civ_sport', '#2a3d72', '#c8ccd4', '', pants_col='#2a3d72'), dict(cut_y=0.95)),
    'civ_worker': (lambda: paint_worker(), dict(cut_y=0.95)),
    'civ_bomber': (lambda: paint_bomber(), dict(cut_y=0.95)),
    'civ_trackjkt': (lambda: paint_trackjacket(), dict(cut_y=0.95)),
    'civ_denim': (lambda: paint_denim(), dict(cut_y=0.95)),
    'civ_polo': (lambda: paint_polo(), dict(cut_y=0.95)),
    'civ_summer': (lambda: paint_summer(), dict(cut_y=0.95)),
    'civ_dandy': (lambda: paint_suit('civ_dandy', '#6e1a26', '#f4f2ec', tie='#141414', pants='#18181a', shoes='#f2f2ee', stubble=0.1, seed=561), dict(cut_back_y=0.86)),
    'civ_brownleather': (lambda: paint_leather('civ_brownleather', '#4a2a18', seed=571), dict(cut_y=0.95)),
}


if __name__ == '__main__':
    which = sys.argv[4:] or ['bomzh', 'cop', 'gang_north', 'gang_south', 'medic']
    res = {}
    for w in which:
        if w == 'bomzh':
            res[w] = paint_bomzh(); res[w]['keep'] = top_keep(cut_y=0.9)
        elif w == 'cop':
            res[w] = paint_cop(); res[w]['keep'] = top_keep(cut_back_y=0.92)
        elif w == 'gang_north':
            res[w] = paint_gang('gang_north', '#1f6e35', '#f2f2f2', 'NORTH SIDE'); res[w]['keep'] = top_keep(cut_y=0.95)
        elif w == 'gang_south':
            res[w] = paint_gang('gang_south', '#5a2a86', '#f0d050', 'SOUTH SIDE', pants_col='#222026'); res[w]['keep'] = top_keep(cut_y=0.95)
        elif w == 'medic':
            res[w] = paint_medic(); res[w]['keep'] = top_keep(cut_y=0.95)
        elif w in PAINT2:
            fn, kw = PAINT2[w]
            res[w] = fn(); res[w]['keep'] = top_keep(**kw)
        kp = os.path.join(OUT, f'{w}_keep.json')
        json.dump(res[w].pop('keep'), open(kp, 'w'))
        res[w]['keep'] = kp
        print(w, res[w])
    json.dump(res, open(os.path.join(OUT, 'skins_' + '_'.join(which) + '.json'), 'w'))
