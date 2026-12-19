# Женские наряды: перекраска атласа woman.glb (один материал Ch03_Body) в UV-пространстве по «карте позиций»
# меша в позе покоя (T-поза, лицом в +Z). Кожа, лицо и волосы сохраняются из оригинала; одежда рисуется заново
# (ткань, складки из оригинальной светотени, швы, принты), при необходимости одежда закрывает живот/руки.
# Наушники и очки — отдельные компоненты меша: их можно убрать (список треугольников keep).
# Запуск: python3 tools/chars/woman_skins.py <woman_dump.json> <diffuse.(webp|png)> <out_dir> [наряды...]
#   woman_dump.json — из dumpmesh.mjs (www/assets/chars/woman.glb), diffuse — базовая текстура Ch03_Body из woman.glb
import sys
import os
import json
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(__file__))
from paintlib import *

DUMP, DIFF, OUT = sys.argv[1:4]
os.makedirs(OUT, exist_ok=True)
D = load_dump(DUMP)
M = D['meshes']['Ch03_Body']
S = 1024
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'

POS, NOR, MASK = raster(M, S)
ORIG = load_img(DIFF, S)
X, Y, Z = POS[..., 0], POS[..., 1], POS[..., 2]
AX = np.abs(X)


def rgb2hsv(c):
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    mx, mn = c.max(-1), c.min(-1)
    d = mx - mn + 1e-6
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    return h * 360, (mx - mn) / (mx + 1e-6), mx


H, SAT, VAL = rgb2hsv(np.clip(ORIG, 0, 1))
L = lum(ORIG)
DETAIL = L - blur(L, 8)            # складки и светотень оригинала
SHADE = blur(L, 20)
# исходные зоны
PANTS = MASK & (Y > 0.2) & (Y < 1.02) & ~((H < 38) & (SAT > 0.25) & (VAL < 0.75) & (Y > 0.95))   # брюки (жёлтые) и манжеты
SHOES = MASK & (Y < 0.2)
TORSO = MASK & (Y >= 0.95) & (Y < 1.36) & (AX < 0.2)
ARMS = MASK & (Y > 1.1) & (AX >= 0.13) & (Y < 1.42)
HEAD = MASK & (Y >= 1.33) & (AX < 0.3)
HANDS = ARMS & (AX > 0.53)


# ---------- компоненты (наушники, очки) ----------
def components():
    P = np.array(M['pos']).reshape(-1, 3)
    I = np.array(M['idx']).reshape(-1, 3)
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
    return comp, P, I


COMP, CP, CI = components()
CEN = CP[CI].mean(1)
_ids, _cnt = np.unique(COMP, return_counts=True)
_info = {}
for c, n in zip(_ids, _cnt):
    s = COMP == c
    _info[c] = (n, CEN[s].mean(0), CEN[s].min(0), CEN[s].max(0))
# наушники: дуга над головой (компонент 200..1000 треугольников, по x до ±0.12, верх выше 1.55)
PHONES = [c for c, (n, ce, mn, mx) in _info.items() if 200 < n < 1000 and mx[1] > 1.55 and mn[1] > 1.35 and mx[0] > 0.1]
# очки: линзы и мелкие детали оправы перед глазами (z > 0.075)
GLASSES = [c for c, (n, ce, mn, mx) in _info.items() if n < 80 and 1.41 < ce[1] < 1.5 and ce[2] > 0.075 and not (abs(ce[0]) > 0.03 and n in (34, 30))]


def keep_tris(drop):
    keep = []
    for k, t in enumerate(CI):
        if COMP[k] in drop:
            continue
        keep += [int(x) for x in t]
    return keep


# ---------- ткань и детали ----------
def fabric(col, var=0.08, seed=0, weave=0.05, detail=1.4, shade=0.35):
    n1 = fbm(POS, 6, 4, seed) - 0.5
    n2 = vnoise(POS, 300, seed + 5) - 0.5
    c = np.broadcast_to(hexrgb(col), POS.shape).copy() if isinstance(col, str) else col
    k = 1 + n1 * var * 2 + n2 * weave + DETAIL * detail + (SHADE - SHADE[MASK].mean()) * shade
    return c * k[..., None]


def denim(col='#3b5178', seed=0):
    img = fabric(col, 0.1, seed, 0.0, detail=1.5)
    tw = (np.sin((Y * 900 + X * 600 + Z * 600)) > 0.3).astype(np.float32)
    img = img * (0.92 + 0.1 * tw)[..., None]
    # потёртости на бёдрах и коленях
    fade = smoothstep(0.4, 0.8, fbm(POS, 4, 3, seed + 1)) * (np.exp(-((Y - 0.75) / 0.12) ** 2) + np.exp(-((Y - 0.55) / 0.05) ** 2) * 0.6) * smoothstep(0.0, 0.08, Z)
    img = mix(img, img * 1.45 + 0.05, np.clip(fade, 0, 1) * 0.7)
    return img


def stitch_line(mask_line, img, col='#c89a50', amt=0.6):
    dash = (np.sin((Y + X) * 420) > 0).astype(np.float32)
    return mix(img, hexrgb(col), mask_line * dash * amt)


def band(v, a, b, soft=0.004):
    return smoothstep(a - soft, a + soft, v) * smoothstep(b + soft, b - soft, v)


def decal_text(img, txt, center, w, h, col, size=None):
    """Простой принт на груди (проекция спереди)"""
    W2, H2 = 256, int(256 * h / w)
    im = Image.new('L', (W2, H2), 0)
    dr = ImageDraw.Draw(im)
    f = ImageFont.truetype(FONT, size or int(H2 * 0.8))
    bb = dr.textbbox((0, 0), txt, font=f)
    dr.text(((W2 - (bb[2] - bb[0])) / 2 - bb[0], (H2 - (bb[3] - bb[1])) / 2 - bb[1]), txt, font=f, fill=255)
    a = np.array(im, np.float32) / 255
    s = (X - center[0]) / w + 0.5
    t = 0.5 - (Y - center[1]) / h
    ok = (s >= 0) & (s < 1) & (t >= 0) & (t < 1) & (NOR[..., 2] > 0.3) & (Z > 0.02) & MASK
    xi = np.clip((s * W2).astype(int), 0, W2 - 1)
    yi = np.clip((t * H2).astype(int), 0, H2 - 1)
    al = a[yi, xi] * ok
    return mix(img, hexrgb(col) * (0.9 + 0.3 * DETAIL[..., None]), al)


def shoes(img, col, sole='#f0f0f0', accent=None, dirt=0.0, gloss=False, seed=7):
    base = fabric(col, 0.05, seed, 0.03, detail=1.0)
    if gloss:
        base = base * (0.9 + 0.5 * np.clip(DETAIL[..., None] * 6, -0.3, 0.6))
    sol = smoothstep(0.035, 0.025, Y)
    base = mix(base, fabric(sole, 0.03, seed + 1, 0.0, 0.5), sol)
    if accent:
        sw = band(Y, 0.05, 0.065, 0.003) * (AX > 0.07)
        base = mix(base, hexrgb(accent), sw)
    if dirt:
        base = mix(base, hexrgb('#4a3f30'), smoothstep(0.45, 0.75, fbm(POS, 20, 3, seed + 2)) * dirt)
    return np.where(SHOES[..., None], base, img)


def skin_cover(img, cover, garment):
    """Одежда поверх кожи/старой одежды в маске cover"""
    return np.where(cover[..., None], garment, img)


def finish(tag, img):
    img = np.where(MASK[..., None], img, ORIG)
    img = dilate(np.clip(img, 0, 1), MASK, 8)
    path = os.path.join(OUT, f'{tag}_diffuse.png')
    save(img, path)
    return path


def dirt_skin(img, amt, seed):
    skin = MASK & (H < 38) & (SAT > 0.25) & (VAL < 0.75) & ~HEAD
    d = smoothstep(0.55, 0.8, fbm(POS, 14, 4, seed)) * amt
    return np.where(skin[..., None], mix(img, img * hexrgb('#7a6450'), d), img)


# =====================================================================
def student():
    img = ORIG.copy()
    # белая футболка до пояса, короткий рукав
    tee = fabric('#eeeeea', 0.05, 11, 0.04, detail=1.6, shade=0.5)
    cover = (TORSO & (Y > 0.99) & (Y < 1.315)) | (ARMS & (AX < 0.25) & (Y > 1.2))
    hem = band(Y, 0.99, 1.008) + (ARMS & (np.abs(AX - 0.245) < 0.006))
    tee = mix(tee, tee * 0.82, np.clip(hem, 0, 1))
    tee = decal_text(tee, 'VX', (0.0, 1.21), 0.12, 0.06, '#2a63c8')
    tee = decal_text(tee, 'UNIVERSITY', (0.0, 1.165), 0.14, 0.022, '#2a63c8')
    img = skin_cover(img, cover, tee)
    # джинсы
    jeans = denim('#41618e', 12)
    belt = band(Y, 0.975, 1.0)
    jeans = mix(jeans, hexrgb('#5a3a22') * (0.9 + DETAIL[..., None]), belt)
    img = np.where(PANTS[..., None], jeans, img)
    img = shoes(img, '#f2f2f0', '#ffffff', accent='#2a63c8', seed=13)
    return img, PHONES + GLASSES


def business():
    img = ORIG.copy()
    navy = '#1d2740'
    jacket = fabric(navy, 0.05, 21, 0.06, detail=1.8, shade=0.5)
    # пиджак: корпус до бёдер, длинный рукав до запястья
    cover = (TORSO & (Y > 0.96)) | (ARMS & (AX < 0.52))
    # блузка в вырезе (V) спереди
    v = (Z > 0.02) & (AX < 0.012 + (Y - 1.12) * 0.45) & (Y > 1.12)
    blouse = fabric('#f4f1ec', 0.03, 22, 0.02, detail=1.2)
    jacket = np.where(v[..., None], blouse, jacket)
    # лацканы: тёмная кромка вдоль выреза
    lap = (Z > 0.02) & (np.abs(AX - (0.012 + (Y - 1.12) * 0.45)) < 0.008) & (Y > 1.12)
    jacket = mix(jacket, hexrgb('#121828'), lap.astype(np.float32) * 0.8)
    # пуговицы и манжеты
    btn = (Z > 0.04) & (AX < 0.008) & ((np.abs(Y - 1.08) < 0.008) | (np.abs(Y - 1.04) < 0.008))
    jacket = mix(jacket, hexrgb('#c8b27a'), btn.astype(np.float32))
    cuff = ARMS & (np.abs(AX - 0.5) < 0.02)
    jacket = mix(jacket, jacket * 0.7, cuff.astype(np.float32))
    pocket = (Z > 0.03) & (band(Y, 1.0, 1.006) > 0.5) & (AX > 0.06) & (AX < 0.14)
    jacket = mix(jacket, jacket * 0.6, pocket)
    img = skin_cover(img, cover, jacket)
    # брюки со стрелками
    tr = fabric('#2b2c31', 0.04, 23, 0.04, detail=1.6)
    crease = (Z > 0.0) & (np.abs(AX - 0.1 + (Y - 0.6) * 0.04) < 0.004)
    tr = mix(tr, tr * 1.35, crease.astype(np.float32) * 0.6)
    img = np.where(PANTS[..., None], tr, img)
    img = shoes(img, '#0e0e10', '#1a1a1a', gloss=True, seed=24)
    return img, PHONES + GLASSES


def fashion():
    img = ORIG.copy()
    # атласный топ цвета пудры (короткий), браслеты, золотая цепочка
    top = fabric('#e2a0b2', 0.04, 31, 0.02, detail=2.2, shade=0.7)
    sheen = np.clip(DETAIL * 8 + 0.2, 0, 1)
    top = mix(top, hexrgb('#ffe0ea'), sheen * 0.35)
    cover = TORSO & (Y > 1.1)
    img = skin_cover(img, cover, top)
    chain = (Z > 0.03) & (np.abs(Y - (1.3 - (X / 0.07) ** 2 * 0.04)) < 0.004) & (AX < 0.07)
    img = mix(img, hexrgb('#e0b84a'), chain.astype(np.float32))
    # широкие кремовые брюки с золотым ремнём
    pants = fabric('#efe5d2', 0.04, 32, 0.03, detail=1.8)
    pants = mix(pants, hexrgb('#1c1a18') * (0.9 + DETAIL[..., None]), band(Y, 0.965, 0.995))
    buckle = (Z > 0.04) & (AX < 0.02) & (band(Y, 0.962, 0.998) > 0.5)
    pants = mix(pants, hexrgb('#e0b84a'), buckle)
    img = np.where(PANTS[..., None], pants, img)
    bangle = ARMS & (np.abs(AX - 0.52) < 0.008)
    img = mix(img, hexrgb('#e0b84a'), bangle.astype(np.float32))
    img = shoes(img, '#f6f2ea', '#d8c8a8', accent='#e0b84a', seed=33)
    return img, PHONES


def surfer():
    img = ORIG.copy()
    teal = '#1aa6a6'
    rash = fabric(teal, 0.05, 41, 0.03, detail=1.6, shade=0.5)
    stripe = ((AX > 0.1) & (AX < 0.13) & (Y < 1.33)) | (ARMS & (np.abs(Z) < 0.01))
    rash = mix(rash, hexrgb('#f4f4f0'), stripe.astype(np.float32))
    cover = (TORSO & (Y > 1.04)) | (ARMS & (AX < 0.34))
    rash = decal_text(rash, 'WAVE', (0.0, 1.2), 0.12, 0.04, '#f4f4f0')
    img = skin_cover(img, cover, rash)
    # шорты-капри с тропическим принтом
    base = fabric('#18325a', 0.05, 42, 0.03, detail=1.6)
    leaf = smoothstep(0.62, 0.66, fbm(POS, 9, 3, 43))
    flower = smoothstep(0.7, 0.73, vnoise(POS, 26, 44))
    base = mix(base, hexrgb('#2f8a5a') * (0.9 + DETAIL[..., None]), leaf)
    base = mix(base, hexrgb('#f08a5d') * (0.9 + DETAIL[..., None]), flower)
    base = mix(base, hexrgb('#f6f0e0'), band(Y, 0.975, 0.995))
    img = np.where(PANTS[..., None], base, img)
    img = shoes(img, '#2fb6b0', '#f4f4f0', accent='#f08a5d', seed=45)
    return img, PHONES


def homeless():
    img = ORIG.copy()
    # растянутый вязаный свитер ниже пояса, рукава до предплечья, дыры и заплатки
    knit = fabric('#6b5440', 0.14, 51, 0.0, detail=1.4, shade=0.5)
    rib = (np.sin(X * 260) > 0).astype(np.float32)
    knit = knit * (0.9 + 0.12 * rib)[..., None]
    knit = mix(knit, hexrgb('#3a2e24'), smoothstep(0.55, 0.8, fbm(POS, 6, 4, 52)) * 0.6)
    patch = (Z > 0.03) & (np.abs(X - 0.06) < 0.03) & (np.abs(Y - 1.08) < 0.025)
    knit = np.where(patch[..., None], fabric('#5a6a4a', 0.1, 53, 0.05), knit)
    hole = smoothstep(0.8, 0.81, fbm(POS, 10, 4, 54))
    cover = (TORSO & (Y > 0.94)) | (ARMS & (AX < 0.44))
    knit = mix(knit, img * 0.6, hole)
    hem = band(Y, 0.94, 0.975) * TORSO + (ARMS & (np.abs(AX - 0.43) < 0.012))
    knit = mix(knit, knit * 0.75, np.clip(hem, 0, 1))
    img = skin_cover(img, cover, knit)
    # штаны цвета хаки, грязь, заплатка на колене
    pants = fabric('#5a5a3c', 0.18, 55, 0.04, detail=1.8)
    pants = mix(pants, hexrgb('#2e2a1e'), smoothstep(0.5, 0.8, fbm(POS, 8, 4, 56)) * 0.7)
    knee = (Z > 0.02) & (np.abs(Y - 0.56) < 0.04) & (np.abs(AX - 0.1) < 0.035)
    pants = np.where(knee[..., None], fabric('#4a3a5a', 0.1, 57, 0.05), pants)
    img = np.where(PANTS[..., None], pants, img)
    img = shoes(img, '#5a5550', '#3a3630', dirt=0.8, seed=58)
    img = dirt_skin(img, 0.5, 59)
    return img, PHONES + GLASSES


OUTFITS = {'w_student': student, 'w_business': business, 'w_fashion': fashion, 'w_surfer': surfer, 'w_homeless': homeless}

if __name__ == '__main__':
    which = sys.argv[4:] or list(OUTFITS)
    res = {}
    print('phones', PHONES, 'glasses', GLASSES)
    for w in which:
        img, drop = OUTFITS[w]()
        d = finish(w, img)
        kp = os.path.join(OUT, f'{w}_keep.json')
        json.dump(keep_tris(set(drop)), open(kp, 'w'))
        res[w] = {'diffuse': d, 'keep': kp}
        print(w, res[w])
    json.dump(res, open(os.path.join(OUT, 'woman_skins.json'), 'w'))
