# Генерация текстур города (фасады с картами ночного света, асфальт, тротуар, крыши).
# Запуск: python3 tools/textures.py
import os
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), '..', 'www', 'assets', 'tex')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)
random.seed(7)


def noise(w, h, scale=8, octaves=4):
    """Фрактальный шум значений (0..1)"""
    out = np.zeros((h, w))
    amp, total = 1.0, 0.0
    for o in range(octaves):
        s = max(1, int(scale * 2 ** o))
        g = rng.random((s + 1, s + 1))
        img = Image.fromarray((g * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        out += np.asarray(img, dtype=np.float32) / 255 * amp
        total += amp
        amp *= 0.5
    return out / total


def save(img, name, q=86):
    img.convert('RGB').save(os.path.join(OUT, name + '.jpg'), quality=q, optimize=True)


def tint(arr, color):
    c = np.array([int(color[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)
    return arr[..., None] * c


def normal_from_height(hgt, strength=2.0):
    gy, gx = np.gradient(hgt.astype(np.float32))
    nx, ny = -gx * strength, -gy * strength
    nz = np.ones_like(nx)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / l, ny / l, nz / l], -1)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8))


# ---------------- Асфальт с разметкой ----------------
def asphalt():
    W, H = 512, 1024  # 14 м поперёк x 28 м вдоль
    n = noise(W, H, 16, 5)
    fine = rng.random((H, W))
    base = 0.27 + (n - 0.5) * 0.10 + (fine - 0.5) * 0.08
    # следы шин (темнее) по полосам
    x = np.arange(W) / W * 14 - 7
    tracks = np.zeros(W)
    for c in (-4.6, -1.6, 1.6, 4.6):
        tracks += np.exp(-((x - c) ** 2) / 0.25) * 0.05
    base -= tracks[None, :]
    rgb = np.stack([base * 1.0, base * 1.01, base * 1.05], -1) * 255
    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    px = lambda m: int((m + 7) / 14 * W)
    # двойная сплошная по центру
    for c in (-0.12, 0.12):
        d.rectangle([px(c) - 3, 0, px(c) + 3, H], fill=(214, 178, 60))
    # краевые линии
    for c in (-5.6, 5.6):
        d.rectangle([px(c) - 4, 0, px(c) + 4, H], fill=(225, 225, 220))
    # прерывистая разметка полос
    for c in (-2.9, 2.9):
        for y in range(0, H, 146):
            d.rectangle([px(c) - 3, y, px(c) + 3, y + 73], fill=(220, 220, 214))
    arr = np.asarray(img).astype(np.float32)
    wear = noise(W, H, 40, 3)[..., None]
    arr = arr * (0.9 + wear * 0.15)
    save(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)), 'asphalt')
    save(normal_from_height(n * 3 + fine * 0.6, 3), 'asphalt_n')
    # асфальт перекрёстка (без разметки)
    n2 = noise(512, 512, 16, 5)
    f2 = rng.random((512, 512))
    b2 = 0.27 + (n2 - 0.5) * 0.10 + (f2 - 0.5) * 0.08
    save(Image.fromarray(np.clip(np.stack([b2, b2 * 1.01, b2 * 1.05], -1) * 255, 0, 255).astype(np.uint8)), 'asphalt_plain')
    # зебра
    img = Image.fromarray(np.clip(np.stack([b2, b2 * 1.01, b2 * 1.05], -1) * 255, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    for x0 in range(18, 512, 74):
        d.rectangle([x0, 30, x0 + 40, 482], fill=(228, 228, 224))
    save(img, 'crosswalk')


# ---------------- Тротуар ----------------
def sidewalk():
    S = 512  # 4 x 4 м
    n = noise(S, S, 8, 4)
    base = 0.62 + (n - 0.5) * 0.12 + (rng.random((S, S)) - 0.5) * 0.06
    hgt = np.ones((S, S))
    tile = S // 8
    for i in range(8):
        for j in range(8):
            v = rng.uniform(-0.035, 0.035)
            base[j * tile:(j + 1) * tile, i * tile:(i + 1) * tile] += v
    for k in range(0, S, tile):
        base[k:k + 2, :] -= 0.18
        base[:, k:k + 2] -= 0.18
        hgt[k:k + 3, :] = 0
        hgt[:, k:k + 3] = 0
    rgb = np.stack([base * 0.98, base * 0.96, base * 0.92], -1) * 255
    save(Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)), 'sidewalk')
    save(normal_from_height(Image.fromarray((hgt * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)), 1.2) if False else normal_from_height(np.asarray(Image.fromarray((hgt * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5))) / 255 * 4 + n, 2.5), 'sidewalk_n')


def concrete():
    S = 512
    n = noise(S, S, 10, 5)
    b = 0.58 + (n - 0.5) * 0.16 + (rng.random((S, S)) - 0.5) * 0.05
    rgb = np.stack([b, b * 0.98, b * 0.95], -1) * 255
    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    for k in (0, 256):
        d.line([(k, 0), (k, S)], fill=(110, 108, 104), width=2)
        d.line([(0, k), (S, k)], fill=(110, 108, 104), width=2)
    save(img, 'concrete')


def roof():
    S = 512
    n = noise(S, S, 12, 4)
    g = rng.random((S, S))
    b = 0.40 + (n - 0.5) * 0.12 + (g - 0.5) * 0.18
    rgb = np.stack([b, b * 0.98, b * 0.96], -1) * 255
    save(Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)), 'roof')


def grass():
    S = 512
    n = noise(S, S, 6, 5)
    g = rng.random((S, S))
    b = 0.5 + (n - 0.5) * 0.5
    r = (0.22 + b * 0.12 + (g - 0.5) * 0.08)
    gg = (0.36 + b * 0.18 + (g - 0.5) * 0.12)
    bl = (0.12 + b * 0.06 + (g - 0.5) * 0.05)
    save(Image.fromarray(np.clip(np.stack([r, gg, bl], -1) * 255, 0, 255).astype(np.uint8)), 'grass')


def dirt():
    S = 512
    n = noise(S, S, 8, 5)
    g = rng.random((S, S))
    b = 0.45 + (n - 0.5) * 0.3 + (g - 0.5) * 0.15
    save(Image.fromarray(np.clip(np.stack([b * 0.62, b * 0.5, b * 0.36], -1) * 255, 0, 255).astype(np.uint8)), 'dirt')


# ---------------- Фасады ----------------
# Текстура = 4 окна x 4 этажа (16 м x 14 м). Пишем две карты: цвет и ночной свет окон.
SKY_TOP = np.array([120, 150, 185])
SKY_BOT = np.array([200, 210, 220])


def glass_patch(w, h, tintc, dark=0.0):
    """Стекло с отражением неба и лёгким градиентом"""
    yy = np.linspace(0, 1, h)[:, None]
    refl = SKY_TOP * (1 - yy[..., None]) + SKY_BOT * yy[..., None]
    refl = np.repeat(refl, w, axis=1)
    t = np.array(tintc, dtype=np.float32)
    col = refl * 0.45 + t * 0.55
    # диагональный блик
    xx = np.linspace(0, 1, w)[None, :]
    streak = np.clip(1 - np.abs((xx + yy * 0.6) % 0.7 - 0.35) * 8, 0, 1) * 30
    col = col + streak[..., None]
    col *= (1 - dark)
    return np.clip(col, 0, 255)


def facade(name, wall, glass, frame, style='punched', W=1024, H=896, sill=True, balcony=False, lit=0.45):
    hgt = noise(W, H, 10, 4)
    wallc = np.array([int(wall[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)
    img = np.ones((H, W, 3)) * wallc * (0.92 + (hgt[..., None] - 0.5) * 0.16 + (rng.random((H, W, 1)) - 0.5) * 0.05)
    emit = np.zeros((H, W, 3))
    fr = np.array([int(frame[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)
    gl = [int(glass[i:i + 2], 16) for i in (1, 3, 5)]
    cw, ch = W // 4, H // 4
    if style == 'brick':
        # кладка
        for y in range(0, H, 14):
            img[y:y + 2, :] = img[y:y + 2, :] * 0.78 + 40
            off = 0 if (y // 14) % 2 else 22
            for x in range(off, W, 44):
                img[y:y + 14, x:x + 2] = img[y:y + 14, x:x + 2] * 0.78 + 40
        img *= (0.9 + rng.random((H // 14 + 1, W // 44 + 1)).repeat(14, 0).repeat(44, 1)[:H, :W, None] * 0.18)
    if style == 'panel':
        for y in range(0, H, ch):
            img[y:y + 3, :] *= 0.75
        for x in range(0, W, cw // 2):
            img[:, x:x + 2] *= 0.82
    for fy in range(4):
        for fx in range(4):
            x0, y0 = fx * cw, fy * ch
            if style == 'curtain':
                gx0, gy0, gx1, gy1 = x0 + 4, y0 + 10, x0 + cw - 4, y0 + ch - 4
                img[y0:y0 + ch, x0:x0 + cw] = fr
            elif style == 'band':
                gx0, gy0, gx1, gy1 = x0, y0 + ch * 0.28, x0 + cw, y0 + ch - 6
                gx0, gy0, gx1, gy1 = int(gx0), int(gy0), int(gx1), int(gy1)
            else:
                ww, wh = int(cw * 0.52), int(ch * 0.58)
                gx0 = x0 + (cw - ww) // 2
                gy0 = y0 + int(ch * 0.2)
                gx1, gy1 = gx0 + ww, gy0 + wh
                img[gy0 - 6:gy1 + 6, gx0 - 6:gx1 + 6] = fr
                # тень откоса
                img[gy0 - 6:gy0 + 4, gx0 - 6:gx1 + 6] *= 0.7
            pw, ph = gx1 - gx0, gy1 - gy0
            darkness = rng.uniform(0.0, 0.35)
            img[gy0:gy1, gx0:gx1] = glass_patch(pw, ph, gl, darkness)
            # переплёт
            if style in ('punched', 'brick', 'panel', 'classic'):
                mx = gx0 + pw // 2
                img[gy0:gy1, mx - 2:mx + 2] = fr
                img[gy0 + ph // 3 - 2:gy0 + ph // 3 + 2, gx0:gx1] = fr
            if style == 'curtain':
                img[gy0:gy1, gx0 + pw // 2 - 1:gx0 + pw // 2 + 1] = fr * 0.9
            # шторы/интерьер
            if rng.random() < 0.5 and style != 'curtain':
                cx = rng.integers(0, 2)
                sx0 = gx0 if cx == 0 else gx0 + pw * 2 // 3
                img[gy0:gy1, sx0:sx0 + pw // 3] = img[gy0:gy1, sx0:sx0 + pw // 3] * 0.6 + np.array(random.choice([(220, 210, 190), (180, 160, 140), (200, 200, 205)])) * 0.4
            if sill and style in ('punched', 'brick', 'panel', 'classic'):
                img[gy1 + 6:gy1 + 12, gx0 - 10:gx1 + 10] = np.minimum(255, fr * 1.1 + 20)
                img[gy1 + 12:gy1 + 16, gx0 - 10:gx1 + 10] *= 0.6
            if balcony and fx % 2 == 0:
                by0 = gy1 + 2
                img[by0:by0 + 24, gx0 - 20:gx1 + 20] = np.array([200, 200, 196])
                for bx in range(gx0 - 20, gx1 + 20, 9):
                    img[by0 - 30:by0, bx:bx + 2] = np.array([60, 60, 60])
                img[by0 - 32:by0 - 28, gx0 - 20:gx1 + 20] = np.array([60, 60, 60])
            # ночной свет
            if rng.random() < lit:
                warm = random.choice([(255, 214, 150), (255, 230, 190), (200, 225, 255), (255, 200, 120)])
                k = rng.uniform(0.55, 1.0)
                e = np.array(warm) * k
                emit[gy0:gy1, gx0:gx1] = e
                if style != 'curtain':
                    emit[gy0:gy1, gx0 + pw // 2 - 2:gx0 + pw // 2 + 2] = 0
    # межэтажные карнизы
    if style in ('classic', 'punched'):
        for fy in range(4):
            y = fy * ch
            img[y:y + 8] = np.minimum(255, img[y:y + 8] * 1.12 + 10)
            img[y + 8:y + 11] *= 0.65
    # грязь снизу каждого этажа (потёки)
    streaks = noise(W, H, 30, 2)
    img *= (0.94 + streaks[..., None] * 0.08)
    save(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)), name)
    save(Image.fromarray(np.clip(emit, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1)), name + '_e', 80)


def storefront():
    """Первый этаж: витрины магазинов (4 секции на 16 м, высота 4.5 м)"""
    W, H = 1024, 288
    img = np.ones((H, W, 3)) * np.array([58, 56, 54])
    emit = np.zeros((H, W, 3))
    cols = [(180, 40, 40), (30, 90, 160), (40, 130, 70), (200, 140, 30), (120, 50, 140), (30, 30, 30)]
    for i in range(4):
        x0 = i * 256
        c = np.array(random.choice(cols))
        img[0:60, x0 + 6:x0 + 250] = c
        img[60:66, x0 + 6:x0 + 250] = c * 0.6
        img[80:H - 10, x0 + 16:x0 + 240] = glass_patch(224, H - 90, (60, 70, 80), 0.1)
        img[80:H - 10, x0 + 126:x0 + 130] = np.array([40, 40, 40])
        img[H - 10:H, x0:x0 + 256] = np.array([90, 88, 84])
        emit[86:H - 14, x0 + 20:x0 + 236] = np.array([255, 225, 170]) * rng.uniform(0.5, 0.9)
        emit[6:56, x0 + 10:x0 + 246] = c * 1.1
    save(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)), 'store')
    save(Image.fromarray(np.clip(emit, 0, 255).astype(np.uint8)), 'store_e', 80)


if __name__ == '__main__':
    asphalt()
    sidewalk()
    concrete()
    roof()
    grass()
    dirt()
    facade('facade0', '#3a4654', '#5a7a92', '#2a3038', style='curtain', lit=0.5)
    facade('facade1', '#8f4a36', '#4a5c6c', '#e8e2d6', style='brick', lit=0.45)
    facade('facade2', '#c9c0ae', '#506070', '#efece4', style='panel', balcony=True, lit=0.5)
    facade('facade3', '#202428', '#3c4a58', '#1a1d20', style='band', lit=0.55)
    facade('facade4', '#d6ccb4', '#445566', '#f2ede0', style='classic', lit=0.4)
    facade('facade5', '#9aa3a8', '#4a5a68', '#d8dcdf', style='punched', lit=0.45)
    facade('house0', '#e9dfc8', '#556677', '#ffffff', style='punched', lit=0.4)
    facade('house1', '#b9c9d2', '#556677', '#ffffff', style='punched', lit=0.4)
    facade('house2', '#a65a44', '#556677', '#f0ece4', style='brick', lit=0.4)
    storefront()
    print('ok', sorted(os.listdir(OUT)))
