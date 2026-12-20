# Текстуры для машин (PIL/numpy): линии панелей кузова, протектор шин, номерной знак, шашечки такси.
import os
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
FONT_C = '/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf'


def _font(sz, cond=False):
    p = FONT_C if cond and os.path.exists(FONT_C) else FONT
    return ImageFont.truetype(p, sz)


def panel_map(path, V, panels, W=1024, H=512):
    """Карта-множитель для краски: швы панелей (тёмная линия + светлая кромка) и мягкое затенение низа.
    V — значения v для точек сечения; panels — список отрезков в координатах (t, индекс точки сечения):
    ('v', t, k0, k1) — вертикальный шов при t от точки k0 до k1, ('h', k, t0, t1) — продольный шов по точке k,
    ('rect', t0, t1, k0, k1) — прямоугольный люк (бензобак)"""
    S = 2
    w, h = W * S, H * S
    img = Image.new('L', (w, h), 242)
    d = ImageDraw.Draw(img)

    def vk(k):
        k0 = int(np.floor(k))
        k1 = min(k0 + 1, len(V) - 1)
        f = k - k0
        return V[k0] + (V[k1] - V[k0]) * f

    def Y(v):
        return (1 - v) * h  # v=1 вверху картинки

    # затенение у порогов (AO) — светлее к верху
    arr = np.array(img, np.float32)
    ys = np.arange(h)[:, None] / h
    v = 1 - ys
    ao = np.clip((v - V[1]) / max(1e-3, V[3] - V[1]), 0, 1)
    arr *= (0.78 + 0.22 * ao)
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    lw = 3
    for p in panels:
        if p[0] == 'v':
            _, t, k0, k1 = p
            x = t * w
            d.line((x + lw, Y(vk(k0)), x + lw, Y(vk(k1))), fill=255, width=lw)
            d.line((x, Y(vk(k0)), x, Y(vk(k1))), fill=40, width=lw)
        elif p[0] == 'h':
            _, k, t0, t1 = p
            y = Y(vk(k))
            d.line((t0 * w, y - lw, t1 * w, y - lw), fill=255, width=lw)
            d.line((t0 * w, y, t1 * w, y), fill=40, width=lw)
        elif p[0] == 'rect':
            _, t0, t1, k0, k1 = p
            d.rounded_rectangle((t0 * w, Y(vk(k1)), t1 * w, Y(vk(k0))), radius=8, outline=50, width=lw)
    img = img.filter(ImageFilter.GaussianBlur(0.8)).resize((W, H), Image.LANCZOS)
    img.convert('RGB').save(path)
    return path


def tire_tex(path, W=512, H=128, blocks=40):
    """U — по окружности, V — по профилю шины (0..1: внутренняя боковина → протектор → внешняя боковина)"""
    rng = np.random.default_rng(3)
    img = np.full((H, W), 34, np.float32)
    v = 1 - (np.arange(H)[:, None] + 0.5) / H
    u = (np.arange(W)[None, :] + 0.5) / W
    tread = (v > 0.36) & (v < 0.64)
    # протектор: блоки с поперечными канавками и продольными ручьями
    bu = (u * blocks) % 1
    groove_x = (np.abs(bu - 0.5) < 0.09)
    zig = (v - 0.5) * 1.2
    groove_x2 = np.abs(((u * blocks + zig * 0.6) % 1) - 0.5) < 0.07
    rib = (np.abs(v - 0.5) < 0.012) | (np.abs(v - 0.43) < 0.01) | (np.abs(v - 0.57) < 0.01)
    t = np.full_like(img, 46)
    t = np.where(np.where(np.abs(v - 0.5) < 0.07, groove_x, groove_x2), 16, t)
    t = np.where(rib, 14, t)
    img = np.where(tread, t, img)
    # боковины: тонкие кольца и «надпись» — штрихи
    for vc in (0.2, 0.8):
        img = np.where(np.abs(v - vc) < 0.008, 58, img)
    side = ((v > 0.08) & (v < 0.3)) | ((v > 0.7) & (v < 0.92))
    marks = ((u * 7) % 1 < 0.22) & ((np.abs(v - 0.15) < 0.035) | (np.abs(v - 0.85) < 0.035))
    hatch = ((u * 600).astype(int) % 3 == 0)
    img = np.where(side & marks & hatch, 60, img)
    img += rng.normal(0, 2.5, img.shape)
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGB').save(path, quality=82)
    return path


def plate_draw(text='A777VX', region='77', W=512, H=112):
    """Оригинальный номерной знак Vexorium: белое поле, буквы/цифры, справа регион и флажок VX"""
    im = Image.new('RGB', (W, H), (250, 250, 246))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((3, 3, W - 4, H - 4), radius=10, outline=(20, 20, 22), width=5)
    rx = int(W * 0.76)
    d.line((rx, 6, rx, H - 6), fill=(20, 20, 22), width=4)
    # основной номер: буква, три цифры, две буквы (меньшие буквы)
    big = _font(int(H * 0.74), True)
    small = _font(int(H * 0.58), True)
    parts = [(text[0], small), (text[1:4], big), (text[4:], small)]
    widths = [d.textbbox((0, 0), s, font=f)[2] for s, f in parts]
    gap = 10
    x = (rx - (sum(widths) + gap * 2)) / 2
    for (s, f), wd in zip(parts, widths):
        bb = d.textbbox((0, 0), s, font=f)
        y = H * 0.9 - bb[3]
        d.text((x, y), s, font=f, fill=(16, 16, 18))
        x += wd + gap
    # регион
    rf = _font(int(H * 0.46), True)
    bb = d.textbbox((0, 0), region, font=rf)
    d.text((rx + (W - rx - bb[2]) / 2 - 2, H * 0.08), region, font=rf, fill=(16, 16, 18))
    tf = _font(int(H * 0.2), True)
    bb = d.textbbox((0, 0), 'VXR', font=tf)
    fx = rx + 10
    d.text((fx, H * 0.66), 'VXR', font=tf, fill=(16, 16, 18))
    # флажок Vexorium: три полосы
    fx2 = fx + bb[2] + 6
    fw, fh = W - 12 - fx2, int(H * 0.2)
    fy = int(H * 0.69)
    for i, c in enumerate([(255, 255, 255), (40, 120, 200), (230, 170, 20)]):
        d.rectangle((fx2, fy + i * fh // 3, fx2 + fw, fy + (i + 1) * fh // 3), fill=c)
    d.rectangle((fx2, fy, fx2 + fw, fy + fh), outline=(30, 30, 30), width=1)
    # крепёжные болты
    for bx in (W * 0.16, W * 0.6):
        d.ellipse((bx - 5, H / 2 - 5 - H * 0.36, bx + 5, H / 2 + 5 - H * 0.36), fill=(170, 170, 170))
    return im


def plate_tex(path, text='A777VX', region='77'):
    plate_draw(text, region).save(path)
    return path


def checker_tex(path, W=256, H=32):
    im = Image.new('RGB', (W, H), (20, 20, 20))
    d = ImageDraw.Draw(im)
    s = H // 2
    for i in range(W // s):
        for j in range(2):
            if (i + j) % 2 == 0:
                d.rectangle((i * s, j * s, i * s + s - 1, j * s + s - 1), fill=(240, 240, 236))
    im.save(path)
    return path


def police_tex(path, W=1024, H=128, text='ПОЛИЦИЯ'):
    """Надпись на боку патрульной машины (на белой полосе дверей), читается слева направо по U"""
    im = Image.new('RGB', (W, H), (246, 246, 246))
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, W, int(H * 0.16)), fill=(30, 70, 170))
    d.rectangle((0, int(H * 0.84), W, H), fill=(30, 70, 170))
    f = _font(int(H * 0.5), True)
    bb = d.textbbox((0, 0), text, font=f)
    d.text(((W - bb[2]) / 2, (H - bb[3]) / 2 - 4), text, font=f, fill=(20, 40, 110))
    im.save(path)
    return path
