# Растеризация «карты позиций» в UV-пространстве и процедурная раскраска одежды персонажа.
# Данные мешей (поза покоя, со скиннингом) — JSON из dumpmesh.mjs.
import json
import numpy as np
from PIL import Image, ImageFilter


def load_dump(path):
    return json.load(open(path))


def raster(mesh, size):
    """Возвращает pos (H,W,3), nor (H,W,3), mask (H,W) для меша в UV-пространстве."""
    H = W = size
    pos = np.zeros((H, W, 3), np.float32)
    nor = np.zeros((H, W, 3), np.float32)
    mask = np.zeros((H, W), bool)
    P = np.array(mesh['pos'], np.float32).reshape(-1, 3)
    N = np.array(mesh['nor'], np.float32).reshape(-1, 3)
    UV = np.array(mesh['uv'], np.float32).reshape(-1, 2) * [W, H]
    I = np.array(mesh['idx']).reshape(-1, 3)
    for t in I:
        a, b, c = UV[t]
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 1
        x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 1
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, W - 1), min(y1, H - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-9:
            continue
        l0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        l1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        l2 = 1 - l0 - l1
        e = -0.02
        inside = (l0 >= e) & (l1 >= e) & (l2 >= e)
        if not inside.any():
            continue
        yy, xx = np.nonzero(inside)
        L = np.stack([l0[inside], l1[inside], l2[inside]], 1)
        pos[yy + y0, xx + x0] = L @ P[t]
        nor[yy + y0, xx + x0] = L @ N[t]
        mask[yy + y0, xx + x0] = True
    n = np.linalg.norm(nor, axis=2, keepdims=True)
    nor = nor / np.maximum(n, 1e-6)
    return pos, nor, mask


def dilate(img, mask, it=12):
    """Заполнить пустые текселы средним соседей (против швов)."""
    img = img.astype(np.float32).copy()
    m = mask.copy()
    for _ in range(it):
        acc = np.zeros_like(img)
        cnt = np.zeros(m.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            sm = np.roll(np.roll(m, dy, 0), dx, 1)
            si = np.roll(np.roll(img, dy, 0), dx, 1)
            acc += si * sm[..., None]
            cnt += sm
        new = (~m) & (cnt > 0)
        img[new] = acc[new] / cnt[new][:, None]
        m = m | new
    img[~m] = img[m].mean(0)
    return img


# ---------- шум ----------
def _hash(ix, iy, iz, seed):
    h = (ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791) ^ (seed * 2654435761)
    h = (h ^ (h >> 13)) * 1274126177
    h = h ^ (h >> 16)
    return (h & 0xffff).astype(np.float32) / 65535.0


def vnoise(p, freq, seed=0):
    q = p * freq
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + w * _hash(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz, seed)
    return out


def fbm(p, freq, oct=4, seed=0):
    s, a, tot = 0, 1.0, 0
    for o in range(oct):
        s = s + a * vnoise(p, freq * 2 ** o, seed + o * 17)
        tot += a
        a *= 0.5
    return s / tot


def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255


def lum(img):
    return img[..., 0] * 0.3 + img[..., 1] * 0.59 + img[..., 2] * 0.11


def blur(a, r):
    im = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8))
    return np.array(im.filter(ImageFilter.GaussianBlur(r)), np.float32) / 255


def load_img(path, size):
    return np.array(Image.open(path).convert('RGB').resize((size, size), Image.LANCZOS), np.float32) / 255


def save(img, path):
    Image.fromarray(np.clip(img * 255, 0, 255).astype(np.uint8)).save(path)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t, np.float32)
    if t.ndim == 2:
        t = t[..., None]
    return a * (1 - t) + b * t
