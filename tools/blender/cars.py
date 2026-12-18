# Генерация машин в Blender: кузов строится по поперечным сечениям (лофт) с арками колёс,
# стёклами, фарами, решёткой, зеркалами и дисками. Запуск: python3 tools/blender/cars.py
import bpy
import bmesh
import math
import os
import sys
sys.path.insert(0, os.path.dirname(__file__))
from common import reset, material, hexcol, new_obj, smooth, prim, join, export, ROOT


def keys(k, t):
    """Плавная интерполяция по ключам [(t, v), ...]"""
    if t <= k[0][0]:
        return k[0][1]
    for (t0, v0), (t1, v1) in zip(k, k[1:]):
        if t <= t1:
            u = (t - t0) / (t1 - t0)
            u = u * u * (3 - 2 * u)
            return v0 + (v1 - v0) * u
    return k[-1][1]


def lerp(a, b, u):
    return a + (b - a) * u


def sec(s, t):
    """Параметры сечения кузова: полуширина, низ, линия окон, высота крыши над ней"""
    e = max(0.0, 1 - min(t, 1 - t) / 0.05)
    e2 = e * e
    w = s['W'] / 2 * keys(s['width'], t) * (1 - 0.16 * e2)
    zbelt = keys(s['belt'], t)
    zb = keys(s['bottom'], t)
    zb = zb + max(0.0, (zbelt - 0.24) - zb) * e2 * 0.55
    return w, zb, zbelt, keys(s['extra'], t)


def mats():
    return {
        'Paint': material('Paint', hexcol('#b8202a'), metal=0.55, rough=0.28, coat=1.0),
        'Glass': material('Glass', hexcol('#0c141c'), metal=0.0, rough=0.04),
        'Plastic': material('Plastic', hexcol('#16181a'), rough=0.75),
        'Chrome': material('Chrome', hexcol('#d0d4d8'), metal=1.0, rough=0.12),
        'Tire': material('Tire', hexcol('#161616'), rough=0.92),
        'Rim': material('Rim', hexcol('#a9adb3'), metal=0.95, rough=0.28),
        'HeadLight': material('HeadLight', hexcol('#f4f6ff'), rough=0.05, emit=hexcol('#fff6dd'), emit_strength=0.6),
        'TailLight': material('TailLight', hexcol('#8a0a0a'), rough=0.1, emit=hexcol('#ff1a1a'), emit_strength=0.5),
        'Indicator': material('Indicator', hexcol('#e08a10'), rough=0.1, emit=hexcol('#ff9a20'), emit_strength=0.3),
        'Plate': material('Plate', hexcol('#f2f2f2'), rough=0.5),
        'Interior': material('Interior', hexcol('#2a2a2c'), rough=0.8),
        'SirenRed': material('SirenRed', hexcol('#ff1010'), rough=0.2, emit=hexcol('#ff0000'), emit_strength=1.5),
        'SirenBlue': material('SirenBlue', hexcol('#1040ff'), rough=0.2, emit=hexcol('#0030ff'), emit_strength=1.5),
        'TaxiSign': material('TaxiSign', hexcol('#ffe27a'), rough=0.3, emit=hexcol('#ffc800'), emit_strength=0.8),
        'Checker': material('Checker', hexcol('#111111'), rough=0.4),
        'White': material('White', hexcol('#f0f0f0'), metal=0.3, rough=0.3, coat=1.0),
    }


SPECS = {
    'sedan': dict(L=4.6, W=1.84, R=0.34, tw=0.24, wr=0.19, wf=0.80,
                  bottom=[(0, 0.42), (0.06, 0.30), (0.94, 0.30), (1, 0.40)],
                  belt=[(0, 0.60), (0.04, 0.86), (0.24, 0.93), (0.74, 0.90), (0.94, 0.80), (1, 0.60)],
                  extra=[(0, 0), (0.20, 0), (0.34, 0.50), (0.60, 0.52), (0.76, 0), (1, 0)],
                  width=[(0, 0.82), (0.05, 0.97), (0.15, 1), (0.85, 1), (0.96, 0.95), (1, 0.82)], tB=0.47),
    'hatch': dict(L=3.95, W=1.76, R=0.31, tw=0.21, wr=0.16, wf=0.82,
                  bottom=[(0, 0.40), (0.05, 0.28), (0.95, 0.28), (1, 0.40)],
                  belt=[(0, 0.62), (0.03, 0.88), (0.6, 0.90), (0.95, 0.80), (1, 0.60)],
                  extra=[(0, 0), (0.03, 0.30), (0.10, 0.56), (0.52, 0.58), (0.70, 0), (1, 0)],
                  width=[(0, 0.88), (0.04, 0.98), (0.15, 1), (0.85, 1), (0.96, 0.95), (1, 0.84)], tB=0.42),
    'suv': dict(L=4.8, W=1.98, R=0.40, tw=0.28, wr=0.18, wf=0.81,
                bottom=[(0, 0.52), (0.05, 0.40), (0.95, 0.40), (1, 0.52)],
                belt=[(0, 0.80), (0.03, 1.08), (0.7, 1.12), (0.94, 1.02), (1, 0.78)],
                extra=[(0, 0), (0.03, 0.52), (0.10, 0.66), (0.62, 0.68), (0.76, 0), (1, 0)],
                width=[(0, 0.90), (0.04, 0.98), (0.12, 1), (0.88, 1), (0.97, 0.96), (1, 0.88)], tB=0.40),
    'muscle': dict(L=4.85, W=1.92, R=0.36, tw=0.30, wr=0.18, wf=0.82,
                   bottom=[(0, 0.40), (0.05, 0.27), (0.95, 0.27), (1, 0.38)],
                   belt=[(0, 0.66), (0.04, 0.84), (0.3, 0.86), (0.66, 0.86), (0.95, 0.80), (1, 0.62)],
                   extra=[(0, 0), (0.12, 0), (0.30, 0.34), (0.52, 0.42), (0.64, 0), (1, 0)],
                   width=[(0, 0.86), (0.05, 0.98), (0.18, 1.02), (0.82, 1), (0.96, 0.95), (1, 0.84)], tB=0.48),
    'sport': dict(L=4.45, W=1.95, R=0.34, tw=0.30, wr=0.19, wf=0.82,
                  bottom=[(0, 0.32), (0.05, 0.20), (0.95, 0.20), (1, 0.26)],
                  belt=[(0, 0.68), (0.06, 0.80), (0.32, 0.82), (0.62, 0.74), (0.92, 0.58), (1, 0.42)],
                  extra=[(0, 0), (0.08, 0.02), (0.28, 0.30), (0.48, 0.36), (0.66, 0), (1, 0)],
                  width=[(0, 0.90), (0.05, 1.0), (0.22, 1.04), (0.55, 0.96), (0.85, 1.0), (1, 0.80)], tB=-1),
    'van': dict(L=5.3, W=2.05, R=0.36, tw=0.26, wr=0.17, wf=0.84,
                bottom=[(0, 0.46), (0.03, 0.36), (0.97, 0.36), (1, 0.46)],
                belt=[(0, 1.02), (0.02, 1.08), (0.74, 1.10), (0.92, 0.98), (1, 0.70)],
                extra=[(0, 0.9), (0.02, 1.25), (0.72, 1.28), (0.80, 1.10), (0.90, 0.30), (0.96, 0), (1, 0)],
                width=[(0, 0.97), (0.02, 1), (0.96, 1), (1, 0.92)], tB=-1, glass=(0.72, 0.82), flat=True),
}


def build_body(name, s, M):
    L, W = s['L'], s['W']
    N = 72
    max_ex = max(v for _, v in s['extra']) or 1
    R = s['R']
    wheels_y = [(-L / 2 + s['wr'] * L), (-L / 2 + s['wf'] * L)]
    Ra = R + 0.07
    flat = s.get('flat', False)
    bm = bmesh.new()
    rings, cs, ts = [], [], []
    for i in range(N + 1):
        t = i / N
        y = -L / 2 + t * L
        w, zb, zbelt, ex = sec(s, t)
        for wy in wheels_y:
            dy = abs(y - wy)
            if dy < Ra:
                zb = max(zb, R + math.sqrt(Ra * Ra - dy * dy) * 0.92)
        c = min(1, ex / max_ex) if not flat else min(1, ex / 0.6)
        wg = w * (0.94 if flat else 0.80)
        roofZ = zbelt + ex
        p2z = min(zb + 0.12, zbelt - 0.16)
        p3z = max(p2z + 0.03, zbelt - 0.07)
        pts = [
            (0, zb), (w * 0.90, zb), (w, p2z), (w * 1.0, p3z), (w * 0.95, zbelt),
            (lerp(w * 0.9, wg, c), zbelt + 0.03),
            (lerp(w * 0.72, wg * (0.97 if flat else 0.86), c), lerp(zbelt + 0.05, roofZ - 0.05, c)),
            (lerp(w * 0.40, wg * (0.75 if flat else 0.55), c), lerp(zbelt + 0.06, roofZ, c)),
            (0, lerp(zbelt + 0.065, roofZ + 0.01, c)),
        ]
        ring = [bm.verts.new((x, y, z)) for x, z in pts]
        ring += [bm.verts.new((-x, y, z)) for x, z in reversed(pts[1:-1])]
        rings.append(ring)
        cs.append(c)
        ts.append(t)
    n = len(rings[0])  # 16
    band_of = lambda k: k if k < 8 else 15 - k
    faces = []
    for i in range(N):
        a, b = rings[i], rings[i + 1]
        cavg = (cs[i] + cs[i + 1]) / 2
        tm = (ts[i] + ts[i + 1]) / 2
        for k in range(n):
            k2 = (k + 1) % n
            f = bm.faces.new((a[k], a[k2], b[k2], b[k]))
            band = band_of(k)
            mi = 0
            if band == 0:
                mi = 2
            glass_range = s.get('glass')
            if band == 5:
                if glass_range:
                    if glass_range[0] < tm < glass_range[1]:
                        mi = 1
                elif cavg > 0.85 and abs(tm - s['tB']) > 0.014:
                    mi = 1
            if band in (6, 7) and not glass_range and 0.06 < cavg < 0.94:
                mi = 1
            if band in (6, 7, 5) and glass_range and tm > glass_range[1] and cavg > 0.04:
                mi = 1
            f.material_index = mi
            faces.append(f)
    # торцы
    rear = bm.faces.new(list(reversed(rings[0])))
    front = bm.faces.new(rings[-1])
    rear.material_index = front.material_index = 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    ob = new_obj(name, bm, [M['Paint'], M['Glass'], M['Plastic']])
    smooth(ob, 35)
    return ob, wheels_y


def wheel(name, M, R, tw, x, y, parent):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    e.location = (x, y, R)
    e.parent = parent
    side = 1 if x > 0 else -1
    tire = prim('cyl', 'tire', M['Tire'], rot=(0, math.pi / 2, 0), vertices=28, radius=R, depth=tw, bevel=0.05)
    rim = prim('cyl', 'rim', M['Rim'], loc=(side * 0.01, 0, 0), rot=(0, math.pi / 2, 0), vertices=24, radius=R * 0.64, depth=tw + 0.02)
    parts = [tire, rim]
    for k in range(5):
        a = k / 5 * math.pi * 2
        sp = prim('cube', 'spoke', M['Chrome'], loc=(side * (tw / 2 + 0.02), math.cos(a) * R * 0.32, math.sin(a) * R * 0.32),
                  rot=(a, 0, 0), scale=(0.02, 0.05, R * 0.3))
        parts.append(sp)
    hub = prim('cyl', 'hub', M['Chrome'], loc=(side * (tw / 2 + 0.03), 0, 0), rot=(0, math.pi / 2, 0), vertices=12, radius=R * 0.15, depth=0.03)
    parts.append(hub)
    w = join(parts, name + '_spin')
    w.parent = e
    w.location = (0, 0, 0)
    smooth(w, 50)
    return e


def details(s, M, body, wheels_y, kind):
    L, W = s['L'], s['W']
    parts = []
    yF, yR = L / 2, -L / 2
    wF, zbF, beltF, _ = sec(s, 1.0)
    wR, zbR, beltR, _ = sec(s, 0.0)
    zF = (zbF + beltF) / 2 + 0.03
    zR = (zbR + beltR) / 2 + 0.04
    hl = (0.2, 0.04, 0.065) if kind != 'sport' else (0.24, 0.04, 0.045)
    for sx in (-1, 1):
        parts.append(prim('sphere', 'hl', M['HeadLight'], loc=(sx * wF * 0.64, yF, zF), scale=hl, segments=16, ring_count=8))
        parts.append(prim('cube', 'tl', M['TailLight'], loc=(sx * wR * 0.68, yR, zR), scale=(0.2, 0.03, 0.06), bevel=0.02))
    if kind != 'sport':
        parts.append(prim('cube', 'grille', M['Plastic'], loc=(0, yF + 0.005, zF - 0.02), scale=(wF * 0.36, 0.03, max(0.05, (beltF - zbF) * 0.28)), bevel=0.01))
        parts.append(prim('cube', 'grillebar', M['Chrome'], loc=(0, yF + 0.03, zF + 0.0), scale=(wF * 0.36, 0.01, 0.008)))
    else:
        parts.append(prim('cube', 'intake', M['Plastic'], loc=(0, yF + 0.005, zbF + 0.05), scale=(wF * 0.6, 0.03, 0.04), bevel=0.01))
        parts.append(prim('cube', 'wing', M['Plastic'], loc=(0, yR + 0.25, keys(s['belt'], 0.05) + 0.2), scale=(W * 0.44, 0.14, 0.02), bevel=0.01))
        for sx in (-1, 1):
            parts.append(prim('cube', 'wingleg', M['Plastic'], loc=(sx * W * 0.3, yR + 0.25, keys(s['belt'], 0.05) + 0.1), scale=(0.02, 0.06, 0.1)))
    # бамперы (тёмная полоса)
    parts.append(prim('cube', 'bumperF', M['Plastic'], loc=(0, yF + 0.01, zbF + 0.03), scale=(wF * 1.02, 0.05, 0.05), bevel=0.02))
    parts.append(prim('cube', 'bumperR', M['Plastic'], loc=(0, yR - 0.01, zbR + 0.03), scale=(wR * 1.02, 0.05, 0.05), bevel=0.02))
    # номера
    parts.append(prim('cube', 'plateF', M['Plate'], loc=(0, yF + 0.05, zbF + 0.06), scale=(0.24, 0.01, 0.055)))
    parts.append(prim('cube', 'plateR', M['Plate'], loc=(0, yR - 0.05, zR - 0.1), scale=(0.24, 0.01, 0.055)))
    # зеркала: у основания лобового стекла
    ex = s['extra']
    tm = None
    for i in range(200):
        t = 1 - i / 200
        if keys(ex, t) > 0.1:
            tm = t
            break
    if tm and kind != 'van':
        ym = -L / 2 + tm * L
        zm = keys(s['belt'], tm) + 0.1
        wm = W / 2 * keys(s['width'], tm)
        for sx in (-1, 1):
            parts.append(prim('cube', 'mirror', M['Paint'], loc=(sx * (wm + 0.07), ym - 0.05, zm), scale=(0.08, 0.05, 0.06), bevel=0.02))
    elif kind == 'van':
        for sx in (-1, 1):
            parts.append(prim('cube', 'mirror', M['Plastic'], loc=(sx * (W / 2 + 0.1), L / 2 - 1.0, 1.35), scale=(0.04, 0.06, 0.14), bevel=0.01))
    # ручки дверей
    belt_mid = keys(s['belt'], 0.5)
    for t in ([0.58, 0.40] if kind in ('sedan', 'suv') else [0.52]):
        yy = -L / 2 + t * L
        for sx in (-1, 1):
            parts.append(prim('cube', 'handle', M['Chrome'], loc=(sx * (W / 2 * keys(s['width'], t) + 0.005), yy, belt_mid - 0.1), scale=(0.015, 0.09, 0.018)))
    # выхлоп
    parts.append(prim('cyl', 'exhaust', M['Chrome'], loc=(W * 0.3, yR - 0.04, zbR + 0.04), rot=(math.pi / 2, 0, 0), vertices=10, radius=0.045, depth=0.18))
    d = join(parts, 'details')
    d.parent = body
    smooth(d, 60)
    return d


def car(name, base, extra=None):
    reset()
    M = mats()
    s = SPECS[base]
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    body, wheels_y = build_body('body', s, M)
    body.parent = root
    det = details(s, M, body, wheels_y, base)
    R, tw = s['R'], s['tw']
    wx = s['W'] / 2 * 0.98 - tw / 2 + 0.02
    names = [('wheel_RL', -wx, wheels_y[0]), ('wheel_RR', wx, wheels_y[0]), ('wheel_FL', -wx, wheels_y[1]), ('wheel_FR', wx, wheels_y[1])]
    for nm, x, y in names:
        wheel(nm, M, R, tw, x, y, root)
    if extra:
        extra(s, M, root)
    # передом к -Y (в glTF это +Z)
    root.rotation_euler = (0, 0, math.pi)
    # имена колёс после поворота: левое/правое меняются местами, переименуем
    for o in root.children:
        if o.name.startswith('wheel_'):
            if o.name.endswith('L'):
                o.name = o.name[:-1] + 'x'
    for o in root.children:
        if o.name.startswith('wheel_') and o.name.endswith('R'):
            o.name = o.name[:-1] + 'L'
    for o in root.children:
        if o.name.startswith('wheel_') and o.name.endswith('x'):
            o.name = o.name[:-1] + 'R'
    objs = [root] + list(root.children_recursive)
    export(os.path.join(ROOT, 'cars', name + '.glb'), objs)


def taxi_extra(s, M, root):
    zr = keys(s['belt'], 0.47) + keys(s['extra'], 0.47)
    y = -s['L'] / 2 + 0.47 * s['L']
    sign = prim('cube', 'taxisign', M['TaxiSign'], loc=(0, y, zr + 0.1), scale=(0.32, 0.12, 0.09), bevel=0.03)
    sign.parent = root
    for sx in (-1, 1):
        st = prim('cube', 'checker', M['Checker'], loc=(sx * (s['W'] / 2 + 0.004), 0, keys(s['belt'], 0.5) - 0.2), scale=(0.004, s['L'] * 0.3, 0.04))
        st.parent = root


def police_extra(s, M, root):
    zr = keys(s['belt'], 0.47) + keys(s['extra'], 0.47)
    y = -s['L'] / 2 + 0.47 * s['L']
    base = prim('cube', 'lightbar', M['Plastic'], loc=(0, y, zr + 0.04), scale=(0.62, 0.13, 0.035), bevel=0.01)
    r = prim('cube', 'sirenR', M['SirenRed'], loc=(-0.3, y, zr + 0.1), scale=(0.28, 0.11, 0.05), bevel=0.02)
    b = prim('cube', 'sirenB', M['SirenBlue'], loc=(0.3, y, zr + 0.1), scale=(0.28, 0.11, 0.05), bevel=0.02)
    for o in (base, r, b):
        o.parent = root
    push = prim('cube', 'pushbar', M['Plastic'], loc=(0, s['L'] / 2 + 0.08, 0.55), scale=(0.55, 0.04, 0.2), bevel=0.02)
    push.parent = root
    for sx in (-1, 1):
        door = prim('cube', 'doorpanel', M['White'], loc=(sx * (s['W'] / 2 * 1.0 + 0.003), -0.1, keys(s['belt'], 0.5) - 0.24), scale=(0.004, 0.95, 0.2))
        door.parent = root


def scooter():
    reset()
    M = mats()
    root = bpy.data.objects.new('scooter', None)
    bpy.context.collection.objects.link(root)
    parts = []
    # корпус: скруглённые формы
    parts.append(prim('cube', 'deck', M['Plastic'], loc=(0, -0.05, 0.32), scale=(0.17, 0.42, 0.04), bevel=0.03))
    parts.append(prim('sphere', 'rearbody', M['Paint'], loc=(0, -0.38, 0.55), scale=(0.2, 0.42, 0.22), segments=20, ring_count=12))
    parts.append(prim('cube', 'seat', M['Interior'], loc=(0, -0.36, 0.78), scale=(0.15, 0.32, 0.05), bevel=0.04))
    parts.append(prim('cube', 'shield', M['Paint'], loc=(0, 0.42, 0.62), rot=(0.25, 0, 0), scale=(0.2, 0.06, 0.32), bevel=0.05))
    parts.append(prim('cyl', 'stem', M['Chrome'], loc=(0, 0.5, 0.82), rot=(-0.3, 0, 0), vertices=10, radius=0.03, depth=0.6))
    parts.append(prim('cyl', 'bar', M['Chrome'], loc=(0, 0.56, 1.08), rot=(0, math.pi / 2, 0), vertices=10, radius=0.02, depth=0.62))
    for sx in (-1, 1):
        parts.append(prim('cyl', 'grip', M['Plastic'], loc=(sx * 0.29, 0.56, 1.08), rot=(0, math.pi / 2, 0), vertices=10, radius=0.028, depth=0.1))
        parts.append(prim('cube', 'mirror', M['Chrome'], loc=(sx * 0.22, 0.54, 1.25), scale=(0.05, 0.01, 0.035)))
    parts.append(prim('sphere', 'lamp', M['HeadLight'], loc=(0, 0.6, 1.0), scale=(0.08, 0.05, 0.06), segments=12, ring_count=8))
    parts.append(prim('sphere', 'tail', M['TailLight'], loc=(0, -0.8, 0.6), scale=(0.07, 0.03, 0.04), segments=10, ring_count=6))
    parts.append(prim('cube', 'fender', M['Paint'], loc=(0, 0.6, 0.42), rot=(0.4, 0, 0), scale=(0.08, 0.2, 0.03), bevel=0.02))
    body = join(parts, 'body')
    body.parent = root
    smooth(body, 45)
    for nm, y in (('wheel_F', 0.62), ('wheel_R', -0.55)):
        e = bpy.data.objects.new(nm, None)
        bpy.context.collection.objects.link(e)
        e.location = (0, y, 0.24)
        e.parent = root
        t = prim('torus', 'tire', M['Tire'], rot=(0, math.pi / 2, 0), major_radius=0.18, minor_radius=0.06, major_segments=24, minor_segments=10)
        r = prim('cyl', 'rim', M['Rim'], rot=(0, math.pi / 2, 0), vertices=16, radius=0.14, depth=0.06)
        w = join([t, r], nm + '_spin')
        w.parent = e
        w.location = (0, 0, 0)
        smooth(w, 50)
    root.rotation_euler = (0, 0, math.pi)
    export(os.path.join(ROOT, 'cars', 'scooter.glb'), [root] + list(root.children_recursive))


if __name__ == '__main__':
    car('sedan', 'sedan')
    car('hatch', 'hatch')
    car('suv', 'suv')
    car('muscle', 'muscle')
    car('sport', 'sport')
    car('van', 'van')
    car('taxi', 'sedan', taxi_extra)
    car('police', 'sedan', police_extra)
    scooter()
