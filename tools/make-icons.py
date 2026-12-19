# Генерация иконок приложения (запуск: python3 tools/make-icons.py)
# Если есть tools/icon-source.png (официальный логотип Vexorium) — иконки делаются из него.
from PIL import Image, ImageDraw, ImageFont
import os
out = os.path.join(os.path.dirname(__file__), '..', 'www', 'icons')
os.makedirs(out, exist_ok=True)
def font(size):
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf']:
        if os.path.exists(f): return ImageFont.truetype(f, size)
    return ImageFont.load_default()
SRC = os.path.join(os.path.dirname(__file__), 'icon-source.png')
if os.path.exists(SRC):
    src = Image.open(SRC).convert('RGB')
    for S in (192, 512):
        src.resize((S, S), Image.LANCZOS).save(os.path.join(out, f'icon-{S}.png'), optimize=True)
    src.resize((512, 512), Image.LANCZOS).save(os.path.join(out, '..', 'img', 'logo.jpg'), quality=88)
    print('ok (из логотипа)')
    raise SystemExit
for S in (192, 512):
    im = Image.new('RGB', (S, S), '#0b0f17')
    d = ImageDraw.Draw(im)
    for y in range(S):
        t = y / S
        r = int(11 + (255 - 11) * t * 0.9); g = int(15 + (122 - 15) * t * 0.7); b = int(23 + (24 - 23) * t)
        d.line([(0, y), (S, y)], fill=(min(r,255), min(g,255), b))
    # силуэт города
    import random; random.seed(3)
    x = 0
    while x < S:
        w = random.randint(S // 14, S // 7); h = random.randint(S // 6, S // 2)
        d.rectangle([x, S - h, x + w, S], fill='#120d22')
        x += w
    f = font(int(S * 0.42))
    d.text((S / 2, S * 0.4), 'V', font=f, fill='#ffd166', anchor='mm', stroke_width=max(2, S // 64), stroke_fill='#1a1006')
    f2 = font(int(S * 0.11))
    d.text((S / 2, S * 0.68), 'VEXORIUM', font=f2, fill='#ffffff', anchor='mm', stroke_width=max(1, S // 128), stroke_fill='#000')
    im.save(os.path.join(out, f'icon-{S}.png'))
print('ok')
