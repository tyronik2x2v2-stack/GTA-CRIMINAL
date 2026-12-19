# Текстуры для пропсов (PIL): табличка бомжа, листва (альфа), билборд, знаки, банкомат, граффити.
import math
import os
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
FONT_C = '/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf'


def _font(sz, cond=False):
    p = FONT_C if cond and os.path.exists(FONT_C) else FONT
    return ImageFont.truetype(p, sz)


def cardboard(w, h, seed=0):
    rng = np.random.default_rng(seed)
    base = np.array([176, 136, 88], np.float32)
    n = rng.normal(0, 6, (h, w))
    n += np.array(Image.fromarray((rng.random((h // 16 + 1, w // 16 + 1)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32) / 255 * 30 - 15
    flute = np.sin(np.arange(w) / 3.0)[None, :] * 3
    img = base[None, None] + (n + flute)[..., None]
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


def handwritten(img, lines, box, size, seed=1, col=(20, 18, 16)):
    random.seed(seed)
    x0, y0, x1, y1 = box
    lh = (y1 - y0) / len(lines)
    for li, line in enumerate(lines):
        f = _font(size)
        widths = [f.getbbox(ch)[2] - f.getbbox(ch)[0] + size * 0.08 if ch != ' ' else size * 0.35 for ch in line]
        tot = sum(widths)
        x = (x0 + x1) / 2 - tot / 2
        yb = y0 + li * lh + lh * 0.12
        for ch, cw in zip(line, widths):
            if ch != ' ':
                tile = Image.new('RGBA', (size * 2, size * 2), (0, 0, 0, 0))
                d = ImageDraw.Draw(tile)
                s2 = int(size * random.uniform(0.9, 1.1))
                d.text((size * 0.4, size * 0.3), ch, font=_font(s2), fill=(*col, 235), stroke_width=1, stroke_fill=(*col, 180))
                tile = tile.rotate(random.uniform(-9, 9), resample=Image.BICUBIC)
                img.alpha_composite(tile, (int(x - size * 0.4), int(yb + random.uniform(-size * 0.08, size * 0.08) - size * 0.3)))
            x += cw
    return img


def sign_tex(path):
    im = cardboard(512, 360, 3).convert('RGBA')
    d = ImageDraw.Draw(im, 'RGBA')
    # потёртости и пятна
    rng = random.Random(5)
    for _ in range(14):
        x, y, r = rng.randint(0, 512), rng.randint(0, 360), rng.randint(6, 30)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(110, 80, 45, 28))
    d.rectangle((0, 0, 511, 359), outline=(110, 80, 50, 255), width=6)
    handwritten(im, ['ПОМОГИТЕ', 'НА ЕДУ'], (30, 50, 482, 320), 70, seed=7)
    d.line((140, 318, 380, 312), fill=(20, 18, 16, 220), width=5)
    im.convert('RGB').save(path)


def leaf_tex(path, seed=0):
    random.seed(seed)
    W = 256
    im = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for _ in range(140):
        cx, cy = random.gauss(W / 2, W / 5), random.gauss(W / 2, W / 5)
        if not (12 < cx < W - 12 and 12 < cy < W - 12):
            continue
        a = random.uniform(0, math.pi * 2)
        L, Wd = random.uniform(14, 24), random.uniform(5, 9)
        g = random.randint(70, 150)
        col = (int(g * 0.45), g, int(g * 0.3), 255)
        pts = []
        for k in range(12):
            t = k / 11 * math.pi * 2
            x, y = math.cos(t) * L, math.sin(t) * Wd * (1 - 0.3 * math.cos(t))
            pts.append((cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)))
        d.polygon(pts, fill=col)
    # тонкие веточки
    for _ in range(6):
        d.line((W / 2, W, random.uniform(40, 216), random.uniform(30, 200)), fill=(70, 50, 30, 255), width=2)
    im.save(path)


def billboard_tex(path):
    W, H = 1024, 512
    im = Image.new('RGB', (W, H))
    a = np.linspace(0, 1, W)[None, :, None]
    grad = (np.array([20, 30, 70]) * (1 - a) + np.array([200, 40, 60]) * a)
    im = Image.fromarray(np.broadcast_to(grad, (H, W, 3)).astype(np.uint8))
    d = ImageDraw.Draw(im)
    d.ellipse((620, 60, 980, 420), fill=(250, 200, 60))
    d.text((60, 90), 'ГОРОД', font=_font(120), fill=(255, 255, 255))
    d.text((60, 230), 'НЕ СПИТ', font=_font(120), fill=(255, 230, 90))
    d.text((64, 400), 'КРУГЛОСУТОЧНО · 24/7', font=_font(44), fill=(230, 230, 240))
    im.save(path)


def stop_tex(path):
    W = 256
    im = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    pts = [(W / 2 + 124 * math.cos(math.pi / 8 + k * math.pi / 4), W / 2 + 124 * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)]
    d.polygon(pts, fill=(245, 245, 245))
    pts = [(W / 2 + 112 * math.cos(math.pi / 8 + k * math.pi / 4), W / 2 + 112 * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)]
    d.polygon(pts, fill=(200, 20, 25))
    f = _font(72)
    bb = d.textbbox((0, 0), 'STOP', font=f)
    d.text(((W - bb[2]) / 2, (W - bb[3]) / 2 - 6), 'STOP', font=f, fill=(255, 255, 255))
    im.save(path)


def oneway_tex(path):
    im = Image.new('RGB', (256, 256), (25, 90, 190))
    d = ImageDraw.Draw(im)
    d.rectangle((6, 6, 249, 249), outline=(255, 255, 255), width=8)
    d.rectangle((110, 90, 146, 230), fill=(255, 255, 255))
    d.polygon([(128, 24), (196, 100), (60, 100)], fill=(255, 255, 255))
    im.save(path)


def atm_tex(path):
    im = Image.new('RGB', (256, 256), (30, 60, 110))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 256, 60), fill=(20, 140, 80))
    d.text((18, 8), 'БАНКОМАТ', font=_font(36), fill=(255, 255, 255))
    d.rectangle((40, 80, 216, 190), fill=(120, 190, 240))
    d.text((60, 110), 'ВСТАВЬТЕ', font=_font(22), fill=(10, 30, 60))
    d.text((80, 140), 'КАРТУ', font=_font(22), fill=(10, 30, 60))
    for i in range(3):
        for j in range(4):
            d.rectangle((70 + i * 40, 200 + j * 13, 100 + i * 40, 210 + j * 13), fill=(200, 200, 205))
    im.save(path)


def police_sign_tex(path):
    im = Image.new('RGB', (512, 128), (20, 40, 110))
    d = ImageDraw.Draw(im)
    d.rectangle((4, 4, 507, 123), outline=(255, 255, 255), width=5)
    f = _font(72)
    bb = d.textbbox((0, 0), 'ПОЛИЦИЯ', font=f)
    d.text(((512 - bb[2]) / 2, (128 - bb[3]) / 2 - 8), 'ПОЛИЦИЯ', font=f, fill=(255, 255, 255))
    im.save(path)


def newspaper_tex(path):
    im = Image.new('RGB', (256, 256), (200, 40, 40))
    d = ImageDraw.Draw(im)
    d.rectangle((30, 90, 226, 230), fill=(225, 225, 215))
    d.text((24, 20), 'ГАЗЕТЫ', font=_font(48), fill=(255, 255, 255))
    for k in range(8):
        d.rectangle((40, 100 + k * 15, 40 + random.randint(90, 176), 106 + k * 15), fill=(60, 60, 60))
    im.save(path)


def graffiti(path, text, col, outline, seed):
    random.seed(seed)
    W, H = 512, 256
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    f = _font(110)
    x = 30
    for ch in text:
        tile = Image.new('RGBA', (200, 220), (0, 0, 0, 0))
        td = ImageDraw.Draw(tile)
        td.text((30, 20), ch, font=f, fill=(*col, 255), stroke_width=9, stroke_fill=(*outline, 255))
        tile = tile.rotate(random.uniform(-14, 14), resample=Image.BICUBIC)
        im.alpha_composite(tile, (x - 30, 40 + random.randint(-15, 15) - 20))
        x += int(f.getbbox(ch)[2] * 0.92)
    # подтёки
    for _ in range(10):
        xx = random.randint(40, min(x, W - 10))
        yy = random.randint(150, 180)
        d.line((xx, yy, xx, yy + random.randint(20, 60)), fill=(*col, 200), width=4)
    im = im.filter(ImageFilter.GaussianBlur(0.6))
    im.save(path)
