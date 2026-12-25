# Генерация иконок приложения (запуск: python3 tools/make-icons.py [--plain])
# Обычная иконка: если есть tools/icon-source.png (официальный логотип Vexorium) — иконки делаются из него.
# Новогодняя иконка (tools/icon-ny-source.png) делается из той же картинки: шапка Деда Мороза,
# снег, ёлочка, гирлянда и надпись «С НОВЫМ ГОДОМ». Обе версии кладутся в www/icons/plain/ и
# www/icons/ny/ (логотипы — www/img/logo-plain.jpg, logo-ny.jpg). Основные icon-192/512 и logo.jpg
# (их берут Android/iOS-сборки) в сезон — с 15 декабря по 14 января — заменяются новогодними, в
# остальное время обычные. В браузере иконку выбирает www/js/appicon.js (учитывает настройку игрока).
# --plain — вернуть обычные основные иконки (новогодние в icons/ny/ остаются).
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os, math, random, sys

HERE = os.path.dirname(os.path.abspath(__file__))
WWW = os.path.join(HERE, '..', 'www')
out = os.path.join(WWW, 'icons')
os.makedirs(out, exist_ok=True)
PLAIN = '--plain' in sys.argv


def font(size):
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
              '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
              'C:/Windows/Fonts/arialbd.ttf']:
        if os.path.exists(f): return ImageFont.truetype(f, size)
    try: return ImageFont.load_default(size)
    except Exception: return ImageFont.load_default()


def base_icon(S):
    """Обычная иконка Vexorium размером SxS."""
    SRC = os.path.join(HERE, 'icon-source.png')
    if os.path.exists(SRC):
        return Image.open(SRC).convert('RGB').resize((S, S), Image.LANCZOS)
    im = Image.new('RGB', (S, S), '#0b0f17')
    d = ImageDraw.Draw(im)
    for y in range(S):
        t = y / S
        r = int(11 + (255 - 11) * t * 0.9); g = int(15 + (122 - 15) * t * 0.7); b = int(23 + (24 - 23) * t)
        d.line([(0, y), (S, y)], fill=(min(r, 255), min(g, 255), b))
    random.seed(3)
    x = 0
    while x < S:
        w = random.randint(S // 14, S // 7); h = random.randint(S // 6, S // 2)
        d.rectangle([x, S - h, x + w, S], fill='#120d22')
        x += w
    d.text((S / 2, S * 0.4), 'V', font=font(int(S * 0.42)), fill='#ffd166', anchor='mm', stroke_width=max(2, S // 64), stroke_fill='#1a1006')
    d.text((S / 2, S * 0.68), 'VEXORIUM', font=font(int(S * 0.11)), fill='#ffffff', anchor='mm', stroke_width=max(1, S // 128), stroke_fill='#000')
    return im


def ny_icon(base):
    """Новогодний вариант иконки. base — RGB-квадрат."""
    S = base.size[0]
    k = S / 512.0
    im = base.convert('RGBA')

    # 1) холодный зимний оттенок и мягкое затемнение по краям
    tint = Image.new('RGBA', (S, S), (20, 70, 120, 46))
    im = Image.alpha_composite(im, tint)
    vig = Image.new('L', (S, S), 0)
    dv = ImageDraw.Draw(vig)
    dv.ellipse([-S * 0.15, -S * 0.15, S * 1.15, S * 1.15], fill=120)
    vig = vig.filter(ImageFilter.GaussianBlur(S * 0.08))
    dark = Image.new('RGBA', (S, S), (0, 8, 22, 255))
    dark.putalpha(Image.eval(vig, lambda v: 255 - v + 40).point(lambda v: min(255, int(v * 0.55))))
    im = Image.alpha_composite(im, dark)

    # 2) заснеженная полоса внизу
    snow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(snow)
    pts = []
    rnd = random.Random(11)
    for i in range(0, 33):
        x = S * i / 32
        y = S * 0.952 - (math.sin(i * 1.7) * 3 + rnd.uniform(-1.5, 1.5)) * k - (5 * k if i in (7, 19) else 0)
        pts.append((x, y))
    d.polygon(pts + [(S, S), (0, S)], fill=(232, 242, 255, 255))
    im = Image.alpha_composite(im, snow.filter(ImageFilter.GaussianBlur(1.0 * k)))
    d = ImageDraw.Draw(im)
    for i in range(20):
        x = rnd.uniform(0.03, 0.97) * S; y = rnd.uniform(0.958, 0.99) * S; r = rnd.uniform(1, 2.2) * k
        d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, 200))

    # 3) снежинки (разного размера, с мягким свечением у крупных)
    flake = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(flake)
    rnd = random.Random(2026)
    for i in range(150):
        x = rnd.uniform(0, 1) * S; y = rnd.uniform(0, 0.92) * S
        r = rnd.choice([1.0, 1.3, 1.8, 2.4, 3.2, 4.2]) * k
        a = int(150 + 105 * (r / (4.2 * k)))
        d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, min(255, a)))
    im = Image.alpha_composite(im, flake)
    glow = flake.filter(ImageFilter.GaussianBlur(2.2 * k))
    glow.putalpha(glow.getchannel('A').point(lambda v: int(v * 0.6)))
    im = Image.alpha_composite(im, glow)

    # 4) гирлянда по верхнему краю
    gar = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(gar)
    cols = [(255, 70, 70), (255, 214, 90), (80, 220, 120), (90, 170, 255), (255, 120, 200)]
    pts = [(S * i / 60, S * 0.035 + math.sin(i / 60 * math.pi * 3) * 9 * k) for i in range(61)]
    d.line(pts, fill=(20, 60, 40, 255), width=max(2, int(2.2 * k)), joint='curve')
    bulbs = []
    for i in range(2, 60, 5):
        x, y = pts[i]
        bulbs.append((x, y + 6 * k, cols[(i // 5) % len(cols)]))
    for x, y, c in bulbs:
        d.ellipse([x - 5.5 * k, y - 5.5 * k, x + 5.5 * k, y + 5.5 * k], fill=c + (255,), outline=(255, 255, 255, 220), width=max(1, int(k)))
    im = Image.alpha_composite(im, gar)
    halo = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(halo)
    for x, y, c in bulbs:
        d.ellipse([x - 11 * k, y - 11 * k, x + 11 * k, y + 11 * k], fill=c + (150,))
    halo = halo.filter(ImageFilter.GaussianBlur(6 * k))
    im = Image.alpha_composite(im, halo)

    # 5) шапка Деда Мороза на короне (левый верх)
    hat = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(hat)
    hs = 0.8
    cx, cy = 0.262 * S, 0.172 * S
    tilt = -0.14
    def T(px, py):
        ca, sa = math.cos(tilt), math.sin(tilt)
        return (cx + (px * ca - py * sa) * S * hs, cy + (px * sa + py * ca) * S * hs)
    cone = [T(-0.105, 0.0), T(0.098, 0.004), T(0.086, -0.060), T(0.064, -0.115), T(0.026, -0.158), T(-0.030, -0.172), T(-0.085, -0.163), T(-0.105, -0.128)]
    d.polygon(cone, fill=(214, 24, 38, 255))
    d.polygon([T(-0.043, -0.017), T(0.017, -0.026), T(-0.009, -0.128), T(-0.060, -0.146)], fill=(240, 60, 66, 255))
    band = [T(-0.122, -0.010), T(0.114, 0.0), T(0.114, 0.040), T(-0.122, 0.032)]
    d.polygon(band, fill=(250, 250, 252, 255))
    for i in range(11):
        px = -0.122 + i * 0.0236
        x, y = T(px, 0.016 + 0.0034 * i)
        r = 0.022 * S * hs
        d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, 255))
    px, py = T(-0.114, -0.161)
    r = 0.036 * S * hs
    d.ellipse([px - r, py - r, px + r, py + r], fill=(255, 255, 255, 255), outline=(200, 214, 232, 255), width=max(1, int(1.5 * k)))
    im = Image.alpha_composite(im, hat)

    # 6) ёлочка справа внизу (снег под ней уже есть)
    tree = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(tree)
    tx, ty = 0.862 * S, 0.948 * S
    d.rectangle([tx - 6 * k, ty - 14 * k, tx + 6 * k, ty], fill=(110, 66, 30, 255))
    greens = [(22, 120, 66, 255), (30, 150, 80, 255), (40, 170, 92, 255)]
    for i, (w, h) in enumerate([(46, 46), (38, 42), (28, 40)]):
        yb = ty - 10 * k - i * 26 * k
        d.polygon([(tx, yb - h * k), (tx - w * k, yb), (tx + w * k, yb)], fill=greens[i], outline=(10, 60, 34, 255))
    rnd = random.Random(5)
    for i in range(16):
        yy = ty - 22 * k - i * 6.6 * k
        spread = max(6, (yy - (ty - 112 * k)) * 0.36)
        xx = tx + rnd.uniform(-spread, spread)
        c = rnd.choice([(255, 70, 70), (255, 214, 90), (90, 170, 255), (255, 255, 255)])
        r = 3.2 * k
        d.ellipse([xx - r, yy - r, xx + r, yy + r], fill=c + (255,))
    star = []
    sy = ty - 126 * k
    for i in range(10):
        ang = -math.pi / 2 + i * math.pi / 5
        rr = (12 if i % 2 == 0 else 5) * k
        star.append((tx + math.cos(ang) * rr, sy + math.sin(ang) * rr))
    d.polygon(star, fill=(255, 216, 80, 255), outline=(255, 240, 170, 255))
    im = Image.alpha_composite(im, tree)

    # 7) надпись «С НОВЫМ ГОДОМ» на красной ленте над снегом
    ban = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(ban)
    y0, y1 = 0.742 * S, 0.842 * S
    d.rounded_rectangle([0.085 * S, y0, 0.795 * S, y1], radius=12 * k, fill=(178, 16, 30, 238), outline=(255, 214, 110, 255), width=max(2, int(2.4 * k)))
    f = font(int(0.066 * S))
    d.text((0.44 * S, (y0 + y1) / 2 + 1 * k), 'С НОВЫМ ГОДОМ', font=f, fill=(255, 255, 255, 255), anchor='mm')
    im = Image.alpha_composite(im, ban)

    # 8) рамка и лёгкое свечение по краю
    fr = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(fr)
    d.rounded_rectangle([3 * k, 3 * k, S - 3 * k, S - 3 * k], radius=S * 0.17, outline=(220, 40, 50, 255), width=max(3, int(7 * k)))
    d.rounded_rectangle([12 * k, 12 * k, S - 12 * k, S - 12 * k], radius=S * 0.155, outline=(255, 255, 255, 110), width=max(1, int(1.6 * k)))
    im = Image.alpha_composite(im, fr)
    return im.convert('RGB')


def save_icon(img, size, path, fmt):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.resize((size, size), Image.LANCZOS).save(path, fmt, optimize=(fmt == 'PNG'), quality=(90 if fmt == 'JPEG' else None))


def ny_season(now=None):
    """Праздничный сезон: с 15 декабря по 14 января (как season() в www/js/winter.js)."""
    import datetime
    now = now or datetime.datetime.now()
    return (now.month == 12 and now.day >= 15) or (now.month == 1 and now.day < 15)


def main():
    big = base_icon(1254)
    if PLAIN:
        for S in (192, 512):
            save_icon(big, S, os.path.join(out, f'icon-{S}.png'), 'PNG')
        save_icon(big, 512, os.path.join(WWW, 'img', 'logo.jpg'), 'JPEG')
        print('обычные иконки: ok')
        return
    ny = ny_icon(base_icon(1024))
    ny.save(os.path.join(HERE, 'icon-ny-source.png'), optimize=True)
    for S in (192, 512):
        save_icon(big, S, os.path.join(out, 'plain', f'icon-{S}.png'), 'PNG')
        save_icon(ny, S, os.path.join(out, 'ny', f'icon-{S}.png'), 'PNG')
    save_icon(big, 512, os.path.join(WWW, 'img', 'logo-plain.jpg'), 'JPEG')
    save_icon(ny, 512, os.path.join(WWW, 'img', 'logo-ny.jpg'), 'JPEG')
    with open(os.path.join(out, 'ny.json'), 'w', encoding='utf-8') as f:
        f.write('{"ny": true}\n')
    # активные файлы (их берут Android/iOS-сборки и старые закладки): в сезон — новогодние
    active = ny if ny_season() else big
    for S in (192, 512):
        save_icon(active, S, os.path.join(out, f'icon-{S}.png'), 'PNG')
    save_icon(active, 512, os.path.join(WWW, 'img', 'logo.jpg'), 'JPEG')
    print('иконки: ok (' + ('новогодние' if ny_season() else 'обычные') + ' активные)')


main()
