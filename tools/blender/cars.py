# Генерация машин в Blender (bpy как модуль Python): кузов строится лофтом по поперечным сечениям
# (монотонные кубические сплайны по ключам), с арками колёс и подкрылками, швами панелей (текстура-множитель
# краски), тонированными стёклами, салоном (сиденья, руль, панель), детальными фарами/фонарями,
# хромом, номерами с текстурой, зеркалами, ручками, выхлопом. Колёса: шина с протектором (лейт-профиль),
# диск со спицами, тормозной диск и суппорт; одна сетка колеса на машину (общая для 4 узлов).
# Запуск: python3 tools/blender/cars.py [модели...]
#
# Контракт с игрой (www/js/assets.js, entities.js):
#  - узлы wheel_FL/FR/RL/RR (у мотоциклов wheel_F/wheel_R) с дочерним *_spin (вращается по X), передние поворачиваются по Y;
#  - материал 'Paint' перекрашивается, 'Glass' прозрачный, HeadLight/TailLight/Siren*/TaxiSign светятся ночью;
#  - модель смотрит в +Z (glTF), левый борт (водитель) — +X.
import bpy
import bmesh
import math
import os
import sys
import tempfile
sys.path.insert(0, os.path.dirname(__file__))
from common import reset, material, hexcol, new_obj, smooth, join, export, ROOT
import common


def prim(kind, name, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), parent=None, bevel=0.0, **kw):
    """Как common.prim, но фаска в один сегмент (экономия треугольников для мобильных)"""
    ob = common.prim(kind, name, mat, loc, rot, scale, parent, 0.0, **kw)
    if bevel:
        bpy.context.view_layer.objects.active = ob
        mod = ob.modifiers.new('bv', 'BEVEL')
        mod.width = bevel
        mod.segments = 1 if bevel < 0.03 else 2
        mod.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return ob
import cartex

TEX = tempfile.mkdtemp(prefix='vx_cartex_')


# ---------- интерполяция ----------
def mono(k):
    """Монотонный кубический сплайн (Fritsch–Carlson) по ключам [(t, v), ...]"""
    xs = [a for a, _ in k]
    ys = [b for _, b in k]
    n = len(k)
    if n == 1:
        return lambda t: ys[0]
    d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    m = [d[0]] + [0.0 if d[i - 1] * d[i] <= 0 else (d[i - 1] + d[i]) / 2 for i in range(1, n - 1)] + [d[-1]]
    for i in range(n - 1):
        if d[i] == 0:
            m[i] = m[i + 1] = 0
        else:
            a, b = m[i] / d[i], m[i + 1] / d[i]
            s = a * a + b * b
            if s > 9:
                tau = 3 / math.sqrt(s)
                m[i], m[i + 1] = tau * a * d[i], tau * b * d[i]

    def f(t):
        if t <= xs[0]:
            return ys[0]
        if t >= xs[-1]:
            return ys[-1]
        i = 0
        while t > xs[i + 1]:
            i += 1
        h = xs[i + 1] - xs[i]
        u = (t - xs[i]) / h
        h00 = 2 * u ** 3 - 3 * u ** 2 + 1
        h10 = u ** 3 - 2 * u ** 2 + u
        h01 = -2 * u ** 3 + 3 * u ** 2
        h11 = u ** 3 - u ** 2
        return h00 * ys[i] + h10 * h * m[i] + h01 * ys[i + 1] + h11 * h * m[i + 1]
    return f


def lerp(a, b, u):
    return a + (b - a) * u


def clamp(v, a, b):
    return a if v < a else b if v > b else v


# ---------- материалы ----------
def tex_mat(name, img, color=(1, 1, 1), metal=0.0, rough=0.5, coat=0.0):
    m = material(name, color, metal=metal, rough=rough, coat=coat)
    nt = m.node_tree
    b = nt.nodes.get('Principled BSDF')
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(img)
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    return m


def mats(spec):
    trim = spec.get('trim', 'black')
    M = {
        'Glass': material('Glass', hexcol('#0b1218'), metal=0.1, rough=0.03, alpha=0.6),
        'Plastic': material('Plastic', hexcol('#141516'), rough=0.82),
        'Trim': material('Trim', hexcol('#0d0e10'), metal=0.2, rough=0.22),
        'Chrome': material('Chrome', hexcol('#e2e6ea'), metal=1.0, rough=0.08),
        'Housing': material('Housing', hexcol('#30343a'), metal=1.0, rough=0.18),
        'Tire': tex_mat('Tire', cartex.tire_tex(os.path.join(TEX, 'tire.jpg')), rough=0.92),
        'Rim': material('Rim', hexcol(spec.get('rimcol', '#b9bec5')), metal=1.0, rough=0.22),
        'Brake': material('Brake', hexcol('#4a4c50'), metal=0.9, rough=0.45),
        'Caliper': material('Caliper', hexcol(spec.get('caliper', '#2a2c30')), metal=0.3, rough=0.35),
        'HeadLight': material('HeadLight', hexcol('#f6f8ff'), rough=0.05, emit=hexcol('#fff4dc'), emit_strength=0.55),
        'TailLight': material('TailLight', hexcol('#b0121a'), rough=0.1, emit=hexcol('#ff1a1a'), emit_strength=0.45),
        'TailLens': material('TailLens', hexcol('#5a0a0e'), metal=0.2, rough=0.08),
        'Indicator': material('Indicator', hexcol('#e08a10'), rough=0.1, emit=hexcol('#ff9a20'), emit_strength=0.25),
        'Reverse': material('Reverse', hexcol('#dfe3e8'), metal=0.4, rough=0.1),
        'Plate': tex_mat('Plate', cartex.plate_tex(os.path.join(TEX, 'plate.png')), rough=0.45),
        'Interior': material('Interior', hexcol(spec.get('interior', '#2b2b2e')), rough=0.85),
        'Dash': material('Dash', hexcol('#18191b'), rough=0.6),
        'Screen': material('Screen', hexcol('#071b27'), metal=0.25, rough=0.16, emit=hexcol('#159ed0'), emit_strength=0.32),
        'SeatAccent': material('SeatAccent', hexcol('#8c1826'), rough=0.72),
    }
    M['WinTrim'] = M['Chrome'] if trim == 'chrome' else M['Trim']
    return M


# ---------- характеристики моделей ----------
# t: 0 — зад, 1 — перёд. belt — линия окон/верх крыльев, cab — высота кабины над belt,
# bottom — низ кузова, width — доля полуширины. win — диапазон боковых стёкол, pillars — стойки (чёрные),
# doors — швы дверей (t), hood/trunk — t заднего края капота и переднего края крышки багажника.
SPECS = {
    # «Бриз»: открытый двухместный кузов, длинный капот, короткая корма.
    'roadster': dict(L=4.16, W=1.82, R=0.315, tw=0.235, wr=0.175, wf=0.81, rim='m14', trim='chrome',
                     bottom=[(0, 0.36), (0.07, 0.23), (0.91, 0.23), (1, 0.30)],
                     belt=[(0, 0.76), (0.15, 0.86), (0.47, 0.80), (0.80, 0.84), (1, 0.59)],
                     cab=[(0, 0), (0.28, 0), (0.34, 0.51), (0.55, 0.51), (0.70, 0), (1, 0)],
                     width=[(0, 0.81), (0.12, 1), (0.51, 0.94), (0.81, 1), (1, 0.83)],
                     win=(0.31, 0.64), pillars=[], doors=[0.31, 0.66], hood=0.70, trunk=0.26,
                     grille='bar', hl='round', tl='wide', seats=2, interior='#ad643a', open_top=True,
                     driver_door=True, roofw=0.78, caliper='#bc3628'),
    # «Импульс»: короткая база, расширенные крылья и контрастная крыша.
    'rally': dict(L=4.04, W=1.86, R=0.33, tw=0.255, wr=0.16, wf=0.82, rim='m10', trim='black',
                  bottom=[(0, 0.36), (0.045, 0.245), (0.96, 0.245), (1, 0.31)],
                  belt=[(0, 0.88), (0.15, 0.97), (0.66, 0.9), (0.85, 0.87), (1, 0.69)],
                  cab=[(0, 0.12), (0.085, 0.55), (0.17, 0.58), (0.53, 0.59), (0.70, 0), (1, 0)],
                  width=[(0, 0.93), (0.12, 1.02), (0.48, 0.96), (0.84, 1.02), (1, 0.90)],
                  win=(0.12, 0.615), pillars=[0.36], doors=[0.36, 0.665], hood=0.70, trunk=0.02,
                  grille='bar', hl='slim', tl='vert', blackroof=True, roofw=0.81,
                  driver_door=True, rimcol='#ffc052', caliper='#da2934'),
    # «Бархан»: высокая посадка, почти вертикальная корма, запаска снаружи.
    'safari': dict(L=4.52, W=1.97, R=0.424, tw=0.295, wr=0.17, wf=0.82, rim='s6', trim='black',
                   bottom=[(0, 0.54), (0.06, 0.44), (0.94, 0.44), (1, 0.52)],
                   belt=[(0, 1.1), (0.1, 1.13), (0.70, 1.13), (0.95, 1.06), (1, 0.97)],
                   cab=[(0, 0.31), (0.035, 0.72), (0.13, 0.76), (0.62, 0.76), (0.71, 0), (1, 0)],
                   width=[(0, 0.98), (0.08, 1), (0.91, 1), (1, 0.97)],
                   win=(0.06, 0.65), pillars=[0.24, 0.455], doors=[0.26, 0.455, 0.681], hood=0.71, trunk=0.02,
                   grille='big', hl='round', tl='vert', cladding=True, roofw=0.86, tumble=0.95,
                   driver_door=True, rimcol='#696963', interior='#604b37'),
    'sedan': dict(L=4.62, W=1.84, R=0.335, tw=0.225, wr=0.195, wf=0.80, rim='y5', trim='chrome',
                  bottom=[(0, 0.44), (0.05, 0.31), (0.95, 0.31), (1, 0.40)],
                  belt=[(0, 0.80), (0.04, 0.87), (0.2, 0.9), (0.72, 0.88), (0.9, 0.82), (0.97, 0.75), (1, 0.66)],
                  cab=[(0, 0), (0.17, 0), (0.33, 0.54), (0.40, 0.58), (0.58, 0.58), (0.665, 0.52), (0.78, 0), (1, 0)],
                  width=[(0, 0.86), (0.05, 0.97), (0.16, 1), (0.84, 1), (0.95, 0.96), (1, 0.86)],
                  win=(0.30, 0.69), pillars=[0.485], doors=[0.31, 0.485, 0.675], hood=0.755, trunk=0.215,
                  grille='bar', hl='slim', tl='wide'),
    'hatch': dict(L=3.98, W=1.76, R=0.31, tw=0.205, wr=0.16, wf=0.825, rim='m10', trim='black',
                  bottom=[(0, 0.42), (0.05, 0.30), (0.95, 0.30), (1, 0.40)],
                  belt=[(0, 0.86), (0.03, 0.90), (0.55, 0.92), (0.82, 0.86), (0.95, 0.78), (1, 0.66)],
                  cab=[(0, 0.18), (0.02, 0.40), (0.08, 0.56), (0.5, 0.58), (0.585, 0.53), (0.71, 0), (1, 0)],
                  width=[(0, 0.90), (0.04, 0.98), (0.15, 1), (0.85, 1), (0.96, 0.95), (1, 0.85)],
                  win=(0.12, 0.63), pillars=[0.43], doors=[0.25, 0.62], hood=0.71, trunk=0.02,
                  grille='hex', hl='swept', tl='vert', spoiler=True),
    'suv': dict(L=4.82, W=1.98, R=0.40, tw=0.27, wr=0.185, wf=0.81, rim='s5', trim='black',
                bottom=[(0, 0.56), (0.05, 0.42), (0.95, 0.42), (1, 0.56)],
                belt=[(0, 1.06), (0.03, 1.10), (0.7, 1.13), (0.9, 1.06), (0.97, 0.98), (1, 0.90)],
                cab=[(0, 0.5), (0.03, 0.62), (0.10, 0.68), (0.6, 0.69), (0.66, 0.62), (0.76, 0), (1, 0)],
                width=[(0, 0.92), (0.03, 0.99), (0.12, 1), (0.88, 1), (0.97, 0.97), (1, 0.9)],
                win=(0.08, 0.66), pillars=[0.25, 0.46], doors=[0.27, 0.46, 0.665], hood=0.76, trunk=0.02,
                grille='big', hl='slim', tl='vert', cladding=True, rails=True, rimcol='#9aa0a8'),
    'muscle': dict(L=4.85, W=1.94, R=0.355, tw=0.28, wr=0.19, wf=0.81, rim='deep', trim='chrome',
                   bottom=[(0, 0.40), (0.05, 0.28), (0.95, 0.28), (1, 0.38)],
                   belt=[(0, 0.80), (0.04, 0.84), (0.3, 0.86), (0.7, 0.86), (0.93, 0.82), (1, 0.70)],
                   cab=[(0, 0), (0.1, 0), (0.29, 0.34), (0.37, 0.43), (0.53, 0.44), (0.635, 0), (1, 0)],
                   width=[(0, 0.88), (0.05, 0.98), (0.2, 1.02), (0.8, 1.0), (0.96, 0.96), (1, 0.88)],
                   win=(0.33, 0.6), pillars=[], doors=[0.33, 0.62], hood=0.64, trunk=0.13,
                   grille='muscle', hl='round', tl='bar', scoop=True, stripes=True, tumble=0.9, roofw=0.72,
                   caliper='#b01818'),
    'sport': dict(L=4.46, W=1.96, R=0.34, tw=0.30, wr=0.20, wf=0.825, rim='m14', trim='black',
                  bottom=[(0, 0.34), (0.05, 0.20), (0.95, 0.20), (1, 0.24)],
                  belt=[(0, 0.76), (0.05, 0.80), (0.28, 0.82), (0.55, 0.76), (0.8, 0.66), (0.95, 0.56), (1, 0.44)],
                  cab=[(0, 0), (0.1, 0), (0.30, 0.26), (0.44, 0.38), (0.52, 0.38), (0.66, 0), (1, 0)],
                  width=[(0, 0.92), (0.06, 1.0), (0.22, 1.05), (0.5, 0.97), (0.8, 1.02), (0.96, 0.96), (1, 0.84)],
                  win=(0.36, 0.6), pillars=[], doors=[0.36, 0.62], hood=0.66, trunk=0.28,
                  grille='none', hl='swept', tl='bar', wing=True, intakes=True, tumble=0.86, roofw=0.66,
                  caliper='#d8a010', blackroof=True, rimcol='#2a2c30'),
    'van': dict(L=5.30, W=2.04, R=0.36, tw=0.25, wr=0.17, wf=0.845, rim='steel', trim='black',
                bottom=[(0, 0.48), (0.03, 0.38), (0.97, 0.38), (1, 0.48)],
                belt=[(0, 1.10), (0.02, 1.12), (0.78, 1.14), (0.9, 1.06), (0.97, 0.92), (1, 0.80)],
                cab=[(0, 1.12), (0.02, 1.2), (0.76, 1.22), (0.82, 1.06), (0.92, 0.2), (0.97, 0), (1, 0)],
                width=[(0, 0.97), (0.02, 1), (0.96, 1), (1, 0.92)],
                win=(0.735, 0.88), pillars=[], doors=[0.73, 0.87, 0.42, 0.02], hood=0.93, trunk=0.0,
                grille='van', hl='slim', tl='vert', tumble=0.97, roofw=0.92, vanwin=True, rimcol='#c8ccd0'),
    'pickup': dict(L=5.25, W=2.0, R=0.41, tw=0.28, wr=0.175, wf=0.815, rim='s6', trim='chrome',
                   bottom=[(0, 0.60), (0.04, 0.46), (0.96, 0.46), (1, 0.58)],
                   belt=[(0, 1.08), (0.02, 1.12), (0.42, 1.13), (0.48, 1.12), (0.78, 1.12), (0.93, 1.06), (1, 0.92)],
                   cab=[(0, 0), (0.4, 0), (0.43, 0.6), (0.6, 0.66), (0.66, 0.6), (0.76, 0), (1, 0)],
                   width=[(0, 0.95), (0.03, 0.99), (0.12, 1), (0.88, 1), (0.97, 0.97), (1, 0.9)],
                   win=(0.44, 0.67), pillars=[0.545], doors=[0.435, 0.545, 0.665], hood=0.77, trunk=0.4,
                   grille='big', hl='slim', tl='vert', cladding=True, bed=(0.02, 0.405), rimcol='#a8adb4'),
    'lux': dict(L=5.15, W=1.92, R=0.36, tw=0.25, wr=0.185, wf=0.80, rim='m10', trim='chrome',
                bottom=[(0, 0.44), (0.05, 0.31), (0.95, 0.31), (1, 0.42)],
                belt=[(0, 0.84), (0.04, 0.92), (0.2, 0.96), (0.72, 0.94), (0.92, 0.86), (1, 0.74)],
                cab=[(0, 0), (0.15, 0), (0.30, 0.5), (0.37, 0.55), (0.6, 0.55), (0.67, 0.5), (0.78, 0), (1, 0)],
                width=[(0, 0.87), (0.05, 0.97), (0.16, 1), (0.84, 1), (0.95, 0.97), (1, 0.88)],
                win=(0.27, 0.70), pillars=[0.49], doors=[0.28, 0.49, 0.685], hood=0.765, trunk=0.19,
                grille='lux', hl='slim', tl='wide', interior='#6a5340', rimcol='#d6dade'),
    'm5f90': dict(L=4.96, W=1.94, R=0.355, tw=0.265, wr=0.195, wf=0.805, rim='m14', trim='black',
                  bottom=[(0, 0.44), (0.05, 0.31), (0.95, 0.31), (1, 0.40)],
                  belt=[(0, 0.81), (0.04, 0.87), (0.2, 0.90), (0.72, 0.88), (0.91, 0.82), (0.97, 0.74), (1, 0.66)],
                  cab=[(0, 0), (0.15, 0), (0.31, 0.49), (0.39, 0.54), (0.59, 0.54), (0.68, 0.47), (0.80, 0), (1, 0)],
                  width=[(0, 0.87), (0.05, 0.97), (0.16, 1), (0.84, 1), (0.95, 0.96), (1, 0.86)],
                  win=(0.29, 0.70), pillars=[0.49], doors=[0.30, 0.49, 0.685], hood=0.765, trunk=0.20,
                  grille='none', hl='slim', tl='wide', blackroof=True, roofc=0.92,
                  caliper='#c51d35', interior='#25272c', rimcol='#25282e'),
}
SPECS['taxi'] = dict(SPECS['sedan'], rim='steel', trim='black', rimcol='#c8ccd0')
SPECS['police'] = dict(SPECS['sedan'], rim='steel', trim='black', rimcol='#2a2c30', grille='bar')

# значения v текстуры для точек сечения 0..10
VV = [0.0, 0.06, 0.12, 0.26, 0.40, 0.48, 0.53, 0.64, 0.76, 0.88, 1.0]
NP = 11


class Body:
    """Лофт кузова: кольца сечений с точками p0..p10 (правая половина), зеркальная левая"""

    def __init__(self, s):
        self.s = s
        self.L, self.W = s['L'], s['W']
        self.f = {k: mono(s[k]) for k in ('bottom', 'belt', 'cab', 'width')}
        self.cmax = max(v for _, v in s['cab']) or 1
        self.wheels_y = [(-self.L / 2 + s['wr'] * self.L), (-self.L / 2 + s['wf'] * self.L)]
        self.Ra = s['R'] + 0.075

    def y(self, t):
        return -self.L / 2 + t * self.L

    def t_of(self, y):
        return (y + self.L / 2) / self.L

    def c(self, t):
        if self.s.get('flatcab'):
            return clamp(self.f['cab'](t) / 0.6, 0, 1)
        return clamp(self.f['cab'](t) / self.cmax, 0, 1)

    def ring(self, t):
        s = self.s
        L = self.L
        y = self.y(t)
        e = max(0.0, 1 - min(t, 1 - t) / 0.045)
        e2 = e * e
        w = self.W / 2 * self.f['width'](t) * (1 - 0.1 * e2)
        belt = self.f['belt'](t)
        zb = self.f['bottom'](t)
        cab = self.f['cab'](t)
        # арки колёс: поднять низ по окружности, лёгкое расширение крыльев
        flare = 0.0
        for wy in self.wheels_y:
            dy = abs(y - wy)
            if dy < self.Ra:
                zb = max(zb, s['R'] + math.sqrt(self.Ra ** 2 - dy * dy) * 0.94)
            if dy < self.Ra + 0.35:
                flare = max(flare, 0.022 * (0.5 + 0.5 * math.cos(math.pi * dy / (self.Ra + 0.35))))
        zs = belt - min(0.1, (belt - zb) * 0.3)
        zb = min(zb, zs - 0.12)
        c = self.c(t)
        tum = s.get('tumble', 0.92)
        wg = w * tum
        wr = w * s.get('roofw', 0.76)
        roofZ = belt + cab
        crown = 0.065 if not s.get('vanwin') else 0.04
        hood = [(w * 0.93, belt + 0.02), (w * 0.79, belt + crown * 0.6), (w * 0.6, belt + crown * 0.85),
                (w * 0.31, belt + crown * 0.97), (0, belt + crown)]
        roof = [(wg, belt + 0.02), (lerp(wg, wr, 0.42) + 0.012, belt + cab * 0.5),
                (wr, roofZ - 0.045), (wr * 0.55, roofZ - 0.004), (0, roofZ + 0.01)]
        if s.get('vanwin'):
            roof[1] = (lerp(wg, wr, 0.5) + 0.006, belt + cab * 0.5)
        up = [(lerp(a[0], b[0], c), lerp(a[1], b[1], c)) for a, b in zip(hood, roof)]
        # передний/задний торец: точки кабины опускаются к капоту, если кабина низко
        wl = w + flare
        pts = [
            (0, zb), (w * 0.86, zb), (w * 0.975 + flare * 0.6, zb + 0.06),
            (wl * 1.0, zb + 0.42 * (zs - zb)), (wl * 1.012, zs), (w * 0.975, belt),
        ] + up
        return y, pts, dict(w=w, zb=zb, belt=belt, zs=zs, c=c, roof=roofZ)

    def samples(self):
        """Точки t: равномерно + сгущение у арок и торцов"""
        ts = set(round(i / 56, 5) for i in range(57))
        for wy in self.wheels_y:
            for k in range(-6, 7):
                y = wy + k / 6 * (self.Ra + 0.04)
                ts.add(round(clamp(self.t_of(y), 0, 1), 5))
        for k in range(1, 4):
            ts.add(round(k * 0.012, 5))
            ts.add(round(1 - k * 0.012, 5))
        if self.s.get('driver_door'):
            ts.update(self.s['doors'])
        if self.s.get('open_top'):
            ts.update((0.28, 0.55, self.s['hood']))
        return sorted(ts)


def face_mat(body, band, tm, cavg, s, kmid):
    """Индекс материала грани: 0 Paint, 1 Glass, 2 Plastic, 3 WinTrim, 4 Trim"""
    if band == 0:
        return 2
    if s.get('cladding') and band == 1:
        return 2
    w0, w1 = s['win']
    tmid_cab = (w0 + w1) / 2
    if band == 5:
        if cavg > 0.55 and w0 - 0.02 < tm < w1 + 0.03:
            return 3
        return 0
    if s.get('bed') and s['bed'][0] - 0.01 < tm < s['bed'][1] and band >= 6:
        return 2
    if band in (6, 7):
        if s.get('vanwin') and w0 < tm < w1 and cavg > 0.2:
            return 1 if band == 6 else 0
        if cavg > 0.9 and w0 < tm < w1:
            for p in s['pillars']:
                if abs(tm - p) < 0.013:
                    return 4
            if s.get('vanwin') and tm < s['win'][0] + 0.01:
                return 0
            return 1
        if 0.3 < cavg <= 0.9 and not s.get('vanwin'):
            return 1
        return 0
    if band in (8, 9):
        if s.get('vanwin'):
            if tm > 0.76 and 0.03 < cavg < 0.985:
                return 1
            return 0
        roof_start = 0.975 if s.get('driver_door') and tm > tmid_cab else s.get('roofc', 0.9)
        if 0.03 < cavg < roof_start:
            if tm > tmid_cab or s.get('rearglass', True):
                return 1
        if s.get('blackroof') and cavg >= s.get('roofc', 0.9):
            return 4
        return 0
    if band == 1 and False:
        return 2
    return 0


def build_body(name, B, M):
    s = B.s
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    rings, meta, ts = [], [], []
    for t in B.samples():
        y, pts, m = B.ring(t)
        ring = [bm.verts.new((x, y, z)) for x, z in pts]
        ring += [bm.verts.new((-x, y, z)) for x, z in reversed(pts[1:-1])]
        rings.append(ring)
        meta.append(m)
        ts.append(t)
    door_faces = []
    n = len(rings[0])  # 20
    pidx = lambda j: j if j <= NP - 1 else 2 * (NP - 1) - j
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        cavg = (meta[i]['c'] + meta[i + 1]['c']) / 2
        tm = (ts[i] + ts[i + 1]) / 2
        for j in range(n):
            j2 = (j + 1) % n
            band = min(pidx(j), pidx(j2))
            if s.get('open_top') and 0.28 < tm < 0.55 and band >= 6:
                continue
            f = bm.faces.new((a[j], a[j2], b[j2], b[j]))
            top_band = 6 if s.get('open_top') else 8
            if s.get('driver_door') and j >= NP and 2 <= band < top_band and s['doors'][-2] < tm < s['doors'][-1]:
                door_faces.append(f)
            f.material_index = face_mat(B, band, tm, cavg, s, j)
            if s.get('open_top') and 0.55 <= tm < s['hood'] and band >= 6:
                f.material_index = 1 if band >= 8 else 3
            for lp, (tt, jj) in zip(f.loops, ((ts[i], j), (ts[i], j2), (ts[i + 1], j2), (ts[i + 1], jj := j))):
                lp[uv].uv = (tt, VV[pidx(jj)])
    # торцы: веер из центральной точки
    for ring, sign in ((rings[0], -1), (rings[-1], 1)):
        cx = sum(v.co.x for v in ring) / len(ring)
        cz = sum(v.co.z for v in ring) / len(ring)
        cv = bm.verts.new((cx, ring[0].co.y + sign * 0.004, cz))
        for j in range(len(ring)):
            v1, v2 = ring[j], ring[(j + 1) % len(ring)]
            f = bm.faces.new((cv, v1, v2) if sign > 0 else (cv, v2, v1))
            f.material_index = 0
            for lp in f.loops:
                lp[uv].uv = (0.5, 0.995)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    materials = [M['Paint'], M['Glass'], M['Plastic'], M['WinTrim'], M['Trim']]
    outer = None
    if door_faces:
        bm.faces.index_update()
        indices = {f.index for f in door_faces}
        door = bm.copy()
        bmesh.ops.delete(door, geom=[f for f in door.faces if f.index not in indices], context='FACES')
        bmesh.ops.delete(bm, geom=door_faces, context='FACES')
        outer = new_obj('door_skin', door, materials)
        smooth(outer, 32)
    ob = new_obj(name, bm, materials)
    smooth(ob, 32)
    return ob, outer


def surf(B, t, k):
    """Точка поверхности (x, y, z) правого борта при t и дробном индексе точки сечения k"""
    y, pts, m = B.ring(t)
    k0 = int(math.floor(k))
    k1 = min(k0 + 1, NP - 1)
    f = k - k0
    return (lerp(pts[k0][0], pts[k1][0], f), y, lerp(pts[k0][1], pts[k1][1], f)), m


def shell(name, B, mat, t0, t1, k0, k1, off=0.006, nt=24, nk=6, both=True, uvmode='tk', side_sign=1):
    """Накладка, повторяющая поверхность кузова (полосы, двери полиции, пластиковые обвесы)"""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    for side in ((1, -1) if both else (side_sign,)):
        grid = []
        for i in range(nt + 1):
            t = lerp(t0, t1, i / nt)
            row = []
            for j in range(nk + 1):
                k = lerp(k0, k1, j / nk)
                (x, y, z), _ = surf(B, t, k)
                row.append((x, y, z))
            grid.append(row)
        verts = []
        for i in range(nt + 1):
            vr = []
            for j in range(nk + 1):
                x, y, z = grid[i][j]
                # нормаль: по соседям
                a = grid[min(i + 1, nt)][j]
                b = grid[max(i - 1, 0)][j]
                c2 = grid[i][min(j + 1, nk)]
                d2 = grid[i][max(j - 1, 0)]
                tx, ty, tz = a[0] - b[0], a[1] - b[1], a[2] - b[2]
                kx, ky, kz = c2[0] - d2[0], c2[1] - d2[1], c2[2] - d2[2]
                nx, ny, nz = ty * kz - tz * ky, tz * kx - tx * kz, tx * ky - ty * kx
                ln = math.sqrt(nx * nx + ny * ny + nz * nz) or 1
                nx, ny, nz = nx / ln, ny / ln, nz / ln
                if nx * 1 + nz * 0.2 < 0 and (k0 + k1) / 2 < 7:
                    nx, ny, nz = -nx, -ny, -nz
                if nz < 0 and (k0 + k1) / 2 >= 7:
                    nx, ny, nz = -nx, -ny, -nz
                vr.append(bm.verts.new((side * (x + nx * off), y + ny * off, z + nz * off)))
            verts.append(vr)
        for i in range(nt):
            for j in range(nk):
                q = [verts[i][j], verts[i + 1][j], verts[i + 1][j + 1], verts[i][j + 1]]
                if side < 0:
                    q = q[::-1]
                f = bm.faces.new(q)
                for lp, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)) if side > 0 else ((i, j + 1), (i + 1, j + 1), (i + 1, j), (i, j))):
                    u = ii / nt
                    if side < 0 and uvmode == 'tk':
                        u = 1 - u
                    lp[uv].uv = (u, jj / nk)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    ob = new_obj(name, bm, [mat])
    # нормали наружу: сравнить с направлением от центра кузова
    me = ob.data
    out = 0
    for p in me.polygons:
        c = p.center
        out += (p.normal.x * c.x + p.normal.z * (c.z - 0.6))
    if out < 0:
        bm2 = bmesh.new()
        bm2.from_mesh(me)
        bmesh.ops.reverse_faces(bm2, faces=bm2.faces[:])
        bm2.to_mesh(me)
        bm2.free()
    smooth(ob, 40)
    return ob


def flat_uv(ob, u=0.5, v=0.995):
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name='UVMap')
    for d in me.uv_layers.active.data:
        d.uv = (u, v)


def panel_texture(B, name):
    s = B.s
    P = []
    doors = s['doors']
    # двери: вертикальные швы от порога до линии окон и нижняя кромка
    for d in doors:
        P.append(('v', d, 1.5, 5))
    if len(doors) >= 2:
        P.append(('h', 1.55, min(doors), max(doors)))
    # бамперы
    fb = 1 - 0.22 / B.L * 2.2
    rb = 0.22 / B.L * 2.2
    P.append(('v', fb + 0.03, 1.3, 3.9))
    P.append(('v', rb - 0.03, 1.3, 3.9))
    # капот: задний край, боковые швы, передний край
    hood = s['hood']
    if hood < 0.99:
        P.append(('v', hood, 5.6, 10))
        P.append(('h', 5.6, hood, 0.985))
        P.append(('v', 0.985, 5.6, 10))
    tr = s['trunk']
    if tr > 0.03:
        P.append(('v', tr, 5.6, 10))
        P.append(('h', 5.6, 0.012, tr))
    elif tr >= 0.0:
        P.append(('v', 0.012, 2.5, 5.5))
    # бензобак на заднем крыле
    fx = s['wr'] + 0.09
    P.append(('rect', fx, fx + 0.035, 3.7, 4.4))
    return cartex.panel_map(os.path.join(TEX, name + '_panel.png'), VV, P)


# ---------- колёса ----------
def lathe(bm, prof, segs, uvl=None, vrange=(0, 1), cap=False):
    """Тело вращения вокруг оси X. prof: [(r, x), ...]"""
    rows = []
    for i in range(segs):
        a = i / segs * math.pi * 2
        rows.append([bm.verts.new((x, math.cos(a) * r, math.sin(a) * r)) for r, x in prof])
    n = len(prof)
    for i in range(segs):
        a, b = rows[i], rows[(i + 1) % segs]
        for j in range(n - 1):
            f = bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
            if uvl is not None:
                for lp, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                    lp[uvl].uv = (ii / segs, lerp(vrange[0], vrange[1], jj / (n - 1)))
    return rows


def wheel_mesh(s, M, name, both=False):
    R, tw = s['R'], s['tw']
    h = tw / 2
    parts = []
    # шина
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    prof = [(R * 0.70, h * 0.80), (R * 0.79, h * 0.98), (R * 0.90, h * 1.0), (R * 0.965, h * 0.93), (R * 0.995, h * 0.76),
            (R, h * 0.4), (R, -h * 0.4), (R * 0.995, -h * 0.76), (R * 0.965, -h * 0.93), (R * 0.90, -h * 1.0),
            (R * 0.79, -h * 0.98), (R * 0.70, -h * 0.80)]
    lathe(bm, prof, 22, uvl)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    tire = new_obj('tire', bm, [M['Tire']])
    parts.append(tire)
    # обод: внешний борт, полка, внутренняя часть (нормали к оси — смотрим изнутри)
    rr = R * 0.70
    bm = bmesh.new()
    prof = [(rr * 0.9, -h * 0.75), (rr * 0.92, h * 0.55), (rr * 0.97, h * 0.82), (rr * 1.04, h * 0.88), (rr * 1.05, h * 0.96), (rr * 0.98, h * 1.0)]
    lathe(bm, prof, 22)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    barrel = new_obj('barrel', bm, [M['Rim']])
    # нормали барабана — к оси (видна внутренняя поверхность)
    for p in barrel.data.polygons:
        pass
    parts.append(barrel)
    design = s.get('rim', 'y5')
    face_x = h * 0.80
    rin = rr * 0.92
    if design == 'steel':
        dish = prim('cyl', 'dish', M['Rim'], loc=(face_x - 0.03, 0, 0), rot=(0, math.pi / 2, 0), vertices=28, radius=rin, depth=0.04)
        parts.append(dish)
        cap = prim('sphere', 'cap', M['Chrome'], loc=(face_x - 0.02, 0, 0), scale=(0.035, rr * 0.42, rr * 0.42), segments=20, ring_count=8)
        parts.append(cap)
        for k in range(8):
            a = k / 8 * math.pi * 2 + 0.2
            hole = prim('cyl', 'hole', M['Brake'], loc=(face_x - 0.005, math.cos(a) * rr * 0.66, math.sin(a) * rr * 0.66), rot=(0, math.pi / 2, 0), vertices=8, radius=rr * 0.1, depth=0.012)
            parts.append(hole)
    else:
        n, wid, dep = {'y5': (10, 0.026, 0.03), 'm10': (10, 0.03, 0.03), 's5': (5, 0.07, 0.04), 'deep': (5, 0.06, 0.035),
                       'm14': (14, 0.018, 0.028), 's6': (6, 0.06, 0.04)}[design]
        for k in range(n):
            a = k / n * math.pi * 2
            if design == 'y5':
                a = (k // 2) / 5 * math.pi * 2 + (0.13 if k % 2 else -0.13)
            r0, r1 = rr * 0.22, rin * 0.98
            ln = r1 - r0
            rm = (r0 + r1) / 2
            sp = prim('cube', 'spoke', M['Rim'], loc=(face_x - 0.01 - (0.02 if design == 'deep' else 0), math.cos(a) * rm, math.sin(a) * rm),
                      rot=(a - math.pi / 2, 0, 0), scale=(dep / 2, wid / 2 * (1.3 if design in ('s5', 's6') else 1), ln / 2), bevel=0.006 if n <= 6 else 0)
            # конусность к ступице
            parts.append(sp)
        hub = prim('cyl', 'hub', M['Rim'], loc=(face_x - 0.01, 0, 0), rot=(0, math.pi / 2, 0), vertices=12, radius=rr * 0.28, depth=0.05)
        parts.append(hub)
        cap = prim('cyl', 'cap', M['Chrome'], loc=(face_x + 0.016, 0, 0), rot=(0, math.pi / 2, 0), vertices=14, radius=rr * 0.13, depth=0.01)
        parts.append(cap)
        if design == 'deep':
            lip = prim('torus', 'lip', M['Chrome'], loc=(face_x + 0.005, 0, 0), rot=(0, math.pi / 2, 0), major_radius=rr * 0.99, minor_radius=0.012, major_segments=28, minor_segments=6)
            parts.append(lip)
        for k in range(5):
            a = k / 5 * math.pi * 2 + 0.3
            nut = prim('cyl', 'nut', M['Chrome'], loc=(face_x + 0.018, math.cos(a) * rr * 0.19, math.sin(a) * rr * 0.19), rot=(0, math.pi / 2, 0), vertices=6, radius=0.011, depth=0.02)
            parts.append(nut)
    if both:
        n0 = len(parts)
        for o in parts[2:n0]:
            c = o.copy()
            c.data = o.data.copy()
            bpy.context.collection.objects.link(c)
            for v in c.data.vertices:
                v.co.x = -v.co.x
            c.location.x = -c.location.x
            c.data.flip_normals()
            parts.append(c)
    # тормозной диск
    disc = prim('cyl', 'disc', M['Brake'], loc=(-h * 0.1, 0, 0), rot=(0, math.pi / 2, 0), vertices=24, radius=rr * 0.82, depth=0.025)
    parts.append(disc)
    # Просверленные отверстия на тормозном роторе: заметны сквозь спицы диска.
    for k in range(12):
        a = k / 12 * math.pi * 2
        parts.append(prim('cyl', 'rotor_drill', M['Plastic'],
                          loc=(-h * 0.1 + 0.014, math.cos(a) * rr * 0.68, math.sin(a) * rr * 0.68),
                          rot=(0, math.pi / 2, 0), vertices=8, radius=0.012, depth=0.003))
    w = join(parts, name)
    smooth(w, 45)
    return w


def caliper_mesh(s, M):
    R, tw = s['R'], s['tw']
    rr = R * 0.70
    c = prim('cube', 'caliper', M['Caliper'], loc=(-tw * 0.02, -rr * 0.6, rr * 0.35), rot=(0.5, 0, 0), scale=(0.035, 0.06, 0.1), bevel=0.015)
    smooth(c, 50)
    return c


def add_wheels(s, B, M, root, xscale=0.98):
    R, tw = s['R'], s['tw']
    wm = wheel_mesh(s, M, 'wheel_mesh')
    cm = caliper_mesh(s, M)
    wx = s['W'] / 2 * xscale - tw / 2 + 0.015
    yR, yF = B.wheels_y
    for nm, x, y in (('wheel_RL', -wx, yR), ('wheel_RR', wx, yR), ('wheel_FL', -wx, yF), ('wheel_FR', wx, yF)):
        e = bpy.data.objects.new(nm, None)
        bpy.context.collection.objects.link(e)
        e.location = (x, y, R)
        e.parent = root
        sp = bpy.data.objects.new(nm + '_spin', wm.data)
        bpy.context.collection.objects.link(sp)
        sp.parent = e
        if x < 0:
            sp.rotation_euler = (0, 0, math.pi)
        cal = bpy.data.objects.new(nm + '_cal', cm.data)
        bpy.context.collection.objects.link(cal)
        cal.parent = e
        if x < 0:
            cal.rotation_euler = (0, 0, math.pi)
    bpy.data.objects.remove(wm)
    bpy.data.objects.remove(cm)


def arch_liners(s, B, M, parts):
    """Подкрылки: тёмные полуцилиндры внутри арок"""
    for wy in B.wheels_y:
        t = B.t_of(wy)
        _, _, m = B.ring(t)
        bm = bmesh.new()
        Ra = B.Ra + 0.01
        x0, x1 = m['w'] * 0.995, m['w'] * 0.995 - 0.42
        segs = 14
        rows = []
        for i in range(segs + 1):
            a = math.radians(-12 + (204 * i / segs))
            yy = wy + math.cos(a) * Ra
            zz = s['R'] + math.sin(a) * Ra * 0.97
            zz = min(zz, B.ring(clamp(B.t_of(yy), 0, 1))[2]['zb'] + 0.005)
            rows.append((yy, zz))
        for side in (1, -1):
            vs = [(bm.verts.new((side * x0, yy, zz)), bm.verts.new((side * x1, yy, zz))) for yy, zz in rows]
            for i in range(segs):
                q = [vs[i][0], vs[i + 1][0], vs[i + 1][1], vs[i][1]]
                if side > 0:
                    q = q[::-1]
                bm.faces.new(q)
            # торец внутрь
        ob = new_obj('liner', bm, [M['Plastic']])
        # нормали к оси колеса
        me = ob.data
        bm2 = bmesh.new()
        bm2.from_mesh(me)
        for f in bm2.faces:
            c = f.calc_center_median()
            to_axis = (0, wy - c.y, s['R'] - c.z)
            if f.normal.y * to_axis[1] + f.normal.z * to_axis[2] < 0:
                f.normal_flip()
        bm2.to_mesh(me)
        bm2.free()
        parts.append(ob)


# ---------- светотехника ----------
def head_lamp(M, x, y, z, w, h, yaw, style, parts, front=True):
    """Фара: корпус-отражатель, линзы-проекторы и полоса ходовых огней"""
    d = 0.1
    sgn = 1 if front else -1
    hs = prim('cube', 'hlhouse', M['Housing'], loc=(x, y - sgn * d * 0.3, z), rot=(0, 0, yaw), scale=(w / 2, d / 2, h / 2), bevel=min(h, w) * 0.3)
    parts.append(hs)
    fy = y + sgn * 0.022
    ca, sa = math.cos(yaw), math.sin(yaw)

    def at(dx, dz, dy=0.0):
        return (x + dx * ca - dy * sa, fy + dx * sa + dy * ca, z + dz)
    if style == 'round':
        for k in (-1, 1):
            r = min(h * 0.45, w * 0.22)
            parts.append(prim('cyl', 'ring', M['Chrome'], loc=at(k * w * 0.24, 0, 0.0), rot=(math.pi / 2, 0, yaw), vertices=18, radius=r * 1.12, depth=0.02))
            parts.append(prim('sphere', 'lens', M['HeadLight'], loc=at(k * w * 0.24, 0, 0.008), rot=(0, 0, yaw), scale=(r, 0.025, r), segments=16, ring_count=8))
        return
    # проекторы
    nproj = 2 if w > 0.3 else 1
    for k in range(nproj):
        px = (k - (nproj - 1) / 2) * w * 0.4 + (w * 0.08 if nproj == 1 else 0) * (1 if x > 0 else -1)
        r = h * 0.3
        parts.append(prim('cyl', 'bezel', M['Chrome'], loc=at(px, -h * 0.05, 0.004), rot=(math.pi / 2, 0, yaw), vertices=14, radius=r * 1.1, depth=0.012))
        parts.append(prim('sphere', 'proj', M['HeadLight'], loc=at(px, -h * 0.05, 0.01), rot=(0, 0, yaw), scale=(r * 0.62, 0.014, r * 0.62), segments=10, ring_count=5))
    # ходовые огни (полоса сверху)
    parts.append(prim('cube', 'drl', M['HeadLight'], loc=at(0, h * 0.36, 0.006), rot=(0, 0, yaw), scale=(w * 0.46, 0.012, h * 0.06), bevel=0.004))
    # поворотник
    parts.append(prim('cube', 'ind', M['Indicator'], loc=at((w * 0.4) * (1 if x > 0 else -1), -h * 0.05, 0.004), rot=(0, 0, yaw), scale=(w * 0.07, 0.01, h * 0.22)))


def tail_lamp(M, x, y, z, w, h, yaw, style, parts):
    sgn = -1
    d = 0.08
    parts.append(prim('cube', 'tlhouse', M['TailLens'], loc=(x, y - sgn * d * 0.45, z), rot=(0, 0, yaw), scale=(w / 2, d / 2, h / 2), bevel=min(w, h) * 0.25))
    ca, sa = math.cos(yaw), math.sin(yaw)
    fy = y + sgn * d * 0.06

    def at(dx, dz, dy=0.0):
        return (x + dx * ca - dy * sa, fy + dx * sa + dy * ca, z + dz)
    # светящиеся элементы: контур-полоса и блок стоп-сигнала
    parts.append(prim('cube', 'tlbar', M['TailLight'], loc=at(0, h * 0.22, -0.004), rot=(0, 0, yaw), scale=(w * 0.44, 0.008, h * 0.08)))
    parts.append(prim('cube', 'tlbar2', M['TailLight'], loc=at(0, -h * 0.22, -0.004), rot=(0, 0, yaw), scale=(w * 0.44, 0.008, h * 0.06)))
    side = 1 if x > 0 else -1
    parts.append(prim('cube', 'tlblock', M['TailLight'], loc=at(side * w * 0.22, 0, -0.004), rot=(0, 0, yaw), scale=(w * 0.2, 0.008, h * 0.12)))
    parts.append(prim('cube', 'rev', M['Reverse'], loc=at(-side * w * 0.2, 0, -0.004), rot=(0, 0, yaw), scale=(w * 0.12, 0.008, h * 0.1)))


def plate(M, x, y, z, front, parts, tilt=0.0):
    rot = (math.pi / 2 + tilt, 0, math.pi) if front else (math.pi / 2 - tilt, 0, 0)
    sgn = 1 if front else -1
    p = prim('plane', 'plate', M['Plate'], loc=(x, y + sgn * 0.02, z), rot=rot, scale=(0.26, 0.06, 1))
    parts.append(p)
    parts.append(prim('cube', 'plateback', M['Plastic'], loc=(x, y, z), rot=(tilt * sgn, 0, 0), scale=(0.275, 0.012, 0.072)))


def hinge_door(outer, B, M, root):
    """Отделяем левую переднюю дверь точно по швам лофта, сохраняя UV и нормали."""
    start, end = B.s['doors'][-2:]
    x = -B.ring(end)[1][4][0]
    pivot = bpy.data.objects.new('driver_door', None)
    bpy.context.collection.objects.link(pivot)
    pivot.parent = root
    pivot.location = (x, B.y(end), 0)

    outer.parent = pivot
    outer.location = -pivot.location
    mid = (start + end) / 2
    bottom = B.f['bottom'](mid) + 0.085
    top = B.f['belt'](mid) - 0.02
    inner = prim('cube', 'door_lining', M['Interior'],
                 loc=(-B.ring(mid)[2]['w'] + 0.067, B.y(mid), (bottom + top) / 2),
                 scale=(0.037, B.L * (end - start) / 2 - 0.02, (top - bottom) / 2), bevel=0.025)
    inner.parent = pivot
    inner.location -= pivot.location
    return pivot


def details(B, M, kind, root, pivot=None):
    s = B.s
    L, W = B.L, B.W
    P = []
    yF, yR = L / 2, -L / 2
    _, ringF, mF = B.ring(0.985)
    _, ringR, mR = B.ring(0.015)
    wF, zbF, beltF = mF['w'], mF['zb'], mF['belt']
    wR, zbR, beltR = mR['w'], mR['zb'], mR['belt']
    zfront_mid = zbF + (beltF - zbF) * 0.62
    # ---- перед ----
    hl = s.get('hl', 'slim')
    if hl == 'round':
        hw, hh = 0.36, 0.16
    elif hl == 'swept':
        hw, hh = 0.42, 0.11
    else:
        hw, hh = 0.40, 0.14
    if kind == 'van':
        hw, hh = 0.3, 0.2
    if kind in ('suv', 'pickup'):
        hh = 0.15
    hz = beltF - hh * 0.75 if hl != 'round' else zfront_mid + 0.02
    if kind == 'sport':
        hz = beltF - 0.07
    hx = wF * 0.95 - hw / 2 - 0.04
    for sx in (-1, 1):
        head_lamp(M, sx * hx, yF + 0.01, hz, hw, hh, sx * -0.12, hl, P)
    g = s.get('grille', 'bar')
    gz = hz - (0.02 if g != 'big' else 0.0)
    gw = max(0.2, hx - hw / 2 - 0.03)
    gh = 0.16 if g in ('bar', 'hex') else 0.24 if g in ('big', 'lux', 'van') else 0.2
    if g == 'muscle':
        gw, gh = hx + hw / 2 + 0.02, 0.2
        gz = hz
    if g != 'none':
        if g == 'lux':
            gw, gh = 0.32, 0.3
            gz = hz - 0.04
        frame = prim('cube', 'gframe', M['Chrome'] if s.get('trim') == 'chrome' or g in ('lux', 'big') else M['Trim'],
                     loc=(0, yF + 0.008, gz), scale=(gw, 0.03, gh / 2), bevel=0.02)
        P.append(frame)
        P.append(prim('cube', 'gmesh', M['Plastic'], loc=(0, yF + 0.022, gz), scale=(gw - 0.025, 0.03, gh / 2 - 0.022)))
        nb = 6 if g == 'lux' else 3 if g in ('bar', 'big', 'van', 'muscle') else 0
        if g == 'lux':
            for k in range(9):
                P.append(prim('cube', 'gv', M['Chrome'], loc=((k - 4) * gw * 0.21, yF + 0.056, gz), scale=(0.007, 0.01, gh / 2 - 0.03)))
        else:
            for k in range(nb):
                zz = gz - gh / 2 + gh * (k + 1) / (nb + 1)
                P.append(prim('cube', 'gbar', M['Chrome'] if s.get('trim') == 'chrome' or g == 'big' else M['Trim'], loc=(0, yF + 0.056, zz), scale=(gw - 0.03, 0.01, 0.009)))
        if g == 'hex':
            for k in range(-4, 5):
                for j in (-1, 1):
                    P.append(prim('cube', 'ghex', M['Chrome'], loc=(k * gw * 0.22, yF + 0.054, gz + j * gh * 0.18), rot=(0, 0.785, 0), scale=(0.02, 0.008, 0.02)))
        # эмблема
        P.append(prim('cyl', 'badge', M['Chrome'], loc=(0, yF + 0.05, gz + (gh / 2 + 0.03 if g in ('bar', 'hex') else 0)), rot=(math.pi / 2, 0, 0), vertices=16, radius=0.04, depth=0.012))
    # нижний воздухозаборник и губа
    iz = zbF + 0.1
    P.append(prim('cube', 'intake', M['Plastic'], loc=(0, yF - 0.005, iz), scale=(wF * 0.55, 0.04, 0.055), bevel=0.02))
    P.append(prim('cube', 'lip', M['Plastic'], loc=(0, yF - 0.03, zbF + 0.015), scale=(wF * 0.75, 0.05, 0.016), bevel=0.01))
    if kind == 'sport':
        for sx in (-1, 1):
            P.append(prim('cube', 'sideintake', M['Plastic'], loc=(sx * wF * 0.66, yF - 0.01, iz + 0.04), rot=(0, 0, sx * -0.25), scale=(0.15, 0.04, 0.07), bevel=0.02))
    # противотуманки
    if kind in ('sedan', 'suv', 'lux', 'pickup', 'hatch', 'taxi', 'police'):
        for sx in (-1, 1):
            P.append(prim('cube', 'fogh', M['Plastic'], loc=(sx * wF * 0.74, yF - 0.01, iz + 0.01), scale=(0.08, 0.03, 0.04), bevel=0.012))
            P.append(prim('cyl', 'fog', M['HeadLight'], loc=(sx * wF * 0.74, yF + 0.016, iz + 0.01), rot=(math.pi / 2, 0, 0), vertices=12, radius=0.03, depth=0.01))
    plate(M, 0, yF + 0.04, iz + 0.005, True, P)
    # ---- зад ----
    tl = s.get('tl', 'wide')
    tz = beltR - 0.1
    if tl == 'vert':
        tw_, th = 0.14, 0.3
        tz = beltR - th / 2 + 0.06
        tx = wR * 0.94 - tw_ / 2
        if kind == 'van':
            th = 0.42
            tz = beltR - 0.3
            tx = wR * 0.96 - tw_ / 2
    elif tl == 'bar':
        tw_, th = wR * 0.95, 0.09
        tx = wR * 0.95 - tw_ / 2
    else:
        tw_, th = 0.42, 0.13
        tx = wR * 0.94 - tw_ / 2
    for sx in (-1, 1):
        tail_lamp(M, sx * tx, yR - 0.012, tz, tw_, th, sx * 0.12 if tl != 'bar' else 0, tl, P)
    if tl == 'bar':
        P.append(prim('cube', 'tlcenter', M['TailLight'], loc=(0, yR - 0.004, tz + 0.02), scale=(wR * 0.1, 0.01, 0.012)))
    pz = zbR + 0.2 if kind not in ('suv', 'van', 'pickup') else beltR - 0.36
    if kind == 'hatch':
        pz = beltR - 0.24
    plate(M, 0, yR - 0.01, pz, False, P)
    P.append(prim('cube', 'diff', M['Plastic'], loc=(0, yR + 0.03, zbR + 0.03), scale=(wR * 0.8, 0.05, 0.04), bevel=0.015))
    # выхлоп
    ex = []
    if kind in ('muscle', 'm5f90'):
        ex = [-0.5, -0.38, 0.38, 0.5]
    elif kind == 'sport':
        ex = [-0.08, 0.08]
    elif kind in ('lux',):
        ex = [-0.55, 0.55]
    elif kind not in ('van',):
        ex = [0.55]
    for xx in ex:
        xw = xx * wR if abs(xx) > 0.2 else xx
        P.append(prim('cyl', 'exh', M['Chrome'], loc=(xw, yR + 0.02, zbR + 0.04), rot=(math.pi / 2, 0, 0), vertices=14, radius=0.04 if kind != 'sport' else 0.05, depth=0.16))
        P.append(prim('cyl', 'exhin', M['Plastic'], loc=(xw, yR - 0.055, zbR + 0.04), rot=(math.pi / 2, 0, 0), vertices=14, radius=0.03 if kind != 'sport' else 0.04, depth=0.01))
    # ---- борта: зеркала и ручки ----
    door_parts = []
    w0, w1 = s['win']
    tm = w1 + 0.005
    (xm, ym, zm), mm = surf(B, tm, 5.3)
    for sx in (-1, 1):
        before = len(P)
        P.append(prim('cube', 'mirarm', M['Trim'], loc=(sx * (xm + 0.04), ym, zm + 0.02), scale=(0.05, 0.035, 0.02), bevel=0.008))
        mh = prim('sphere', 'mirror', M['Paint'], loc=(sx * (xm + 0.13), ym - 0.01, zm + 0.07), scale=(0.1, 0.055, 0.065), segments=14, ring_count=8)
        flat_uv(mh)
        P.append(mh)
        P.append(prim('cube', 'mirglass', M['Chrome'], loc=(sx * (xm + 0.135), ym - 0.06, zm + 0.07), scale=(0.08, 0.005, 0.048), bevel=0.01))
        # Тонкий повторитель поворота на корпусе зеркала.
        P.append(prim('cube', 'mirror_signal', M['Indicator'], loc=(sx * (xm + 0.19), ym + 0.018, zm + 0.075), scale=(0.014, 0.038, 0.012), bevel=0.005))
        if pivot and sx < 0:
            door_parts.extend(P[before:])
            del P[before:]
    doors = sorted(s['doors'])
    hdoors = doors[:-1] if kind != 'van' else [0.75]
    for d0 in hdoors:
        nxt = [d for d in doors if d > d0]
        if not nxt:
            continue
        th = d0 + 0.025 * 4.6 / L
        (xh, yh, zh), _ = surf(B, th + 0.02, 4.0)
        for sx in (-1, 1):
            target = door_parts if pivot and sx < 0 and d0 == doors[-2] else P
            target.append(prim('cube', 'handle', M['Chrome'] if s.get('trim') == 'chrome' else M['Trim'], loc=(sx * (xh + 0.006), yh, zh - 0.035), scale=(0.012, 0.075, 0.014), bevel=0.006))
    # Подвижная часть молдингов и полос идёт вместе с дверью.
    def side_strip(name, mat, t0, t1, k0, k1, off, nt, nk):
        if not pivot:
            P.append(shell(name, B, mat, t0, t1, k0, k1, off=off, nt=nt, nk=nk))
            return
        P.append(shell(name, B, mat, t0, t1, k0, k1, off=off, nt=nt, nk=nk, both=False))
        left, right = doors[-2:]
        for a, b, target in [(t0, left, P), (left, right, door_parts), (right, t1, P)]:
            a, b = max(a, t0), min(b, t1)
            if b > a:
                count = max(2, round(nt * (b - a) / (t1 - t0)))
                target.append(shell(name, B, mat, a, b, k0, k1, off=off, nt=count, nk=nk, both=False, side_sign=-1))

    if kind != 'van':
        side_strip('side_skirt', M['Plastic'], max(0.04, doors[0] + 0.015), min(0.96, doors[-1] - 0.015),
                   2.22, 2.48, 0.014, 24, 2)
    if kind == 'rally':
        for a, b, material_name in [(2.72, 3.15, 'Stripe'), (3.20, 3.34, 'Caliper')]:
            side_strip('livery', M[material_name], 0.055, 0.94, a, b, 0.008, 72, 2)
    # Стеклоочистители и антенна на крыше.
    cab_samples = [i / 200 for i in range(201) if B.c(i / 200) > 0.35]
    if cab_samples and not s.get('open_top'):
        front_base = min(0.97, max(cab_samples) + 0.055)
        _, _, fm = B.ring(front_base)
        fy, fz = B.y(front_base), fm['belt'] + 0.024
        for sx in (-1, 1):
            P.append(prim('cube', 'wiper_arm', M['Trim'], loc=(sx * 0.18, fy, fz),
                          rot=(0, 0, sx * 0.18), scale=(0.17, 0.008, 0.006), bevel=0.003))
            P.append(prim('cube', 'wiper_blade', M['Plastic'], loc=(sx * 0.29, fy + 0.045, fz + 0.004),
                          rot=(0, 0, sx * 0.18), scale=(0.12, 0.009, 0.005), bevel=0.003))
        rear_t = max(0.035, min(cab_samples) - 0.045)
        _, _, rm = B.ring(rear_t)
        if kind in ('hatch', 'suv', 'pickup', 'van'):
            P.append(prim('cube', 'rear_wiper', M['Trim'],
                          loc=(0, B.y(rear_t), rm['belt'] + B.f['cab'](rear_t) * 0.58),
                          rot=(0, 0, 0.12), scale=(0.19, 0.008, 0.006), bevel=0.003))
        roof_t = sum(cab_samples) / len(cab_samples)
        _, _, am = B.ring(roof_t)
        P.append(prim('cube', 'antenna_base', M['Trim'], loc=(0, B.y(roof_t), am['roof'] + 0.009),
                      scale=(0.045, 0.07, 0.012), bevel=0.006))
        P.append(prim('cube', 'shark_fin_antenna', M['Paint'], loc=(0, B.y(roof_t) + 0.018, am['roof'] + 0.038),
                      rot=(-0.16, 0, 0), scale=(0.014, 0.065, 0.035), bevel=0.009))
    # молдинг по нижней части дверей
    if s.get('trim') == 'chrome' and kind not in ('pickup',):
        side_strip('molding', M['Chrome'], doors[0] + 0.005, doors[-1] - 0.005, 2.55, 2.75, 0.004, 12, 1)
    # подкрылки
    arch_liners(s, B, M, P)
    # ---- особенности моделей ----
    if s.get('cladding'):
        for wy in B.wheels_y:
            t = B.t_of(wy)
            dt = (B.Ra + 0.1) / L
            P.append(shell('arch', B, M['Plastic'], t - dt, t + dt, 1.0, 2.8, off=0.012, nt=12, nk=2))
    if s.get('rails'):
        t0, t1 = 0.12, 0.62
        for sx in (-1, 1):
            (x0, y0, z0), m0 = surf(B, t0, 8.6)
            (x1, y1, z1), m1 = surf(B, t1, 8.6)
            rail = prim('cube', 'rail', M['Chrome'], loc=(sx * (x0 + x1) / 2, (y0 + y1) / 2, max(z0, z1) + 0.035), scale=(0.02, (y1 - y0) / 2, 0.015), bevel=0.008)
            P.append(rail)
            for t in (t0 + 0.02, (t0 + t1) / 2, t1 - 0.02):
                (xx, yy, zz), _ = surf(B, t, 8.6)
                P.append(prim('cube', 'railleg', M['Trim'], loc=(sx * xx, yy, zz + 0.025), scale=(0.025, 0.04, 0.03), bevel=0.008))
        P.append(prim('cube', 'skid', M['Chrome'], loc=(0, yF - 0.02, zbF + 0.03), scale=(wF * 0.4, 0.04, 0.025), bevel=0.01))
    if s.get('spoiler'):
        t = 0.02
        (x, y, z), m = surf(B, 0.015, 10)
        _, _, m = B.ring(0.075)
        P.append(prim('cube', 'spoiler', M['Paint'], loc=(0, B.y(0.035), m['roof'] + 0.005), rot=(-0.12, 0, 0), scale=(m['w'] * 0.72, 0.13, 0.016), bevel=0.012))
        flat_uv(P[-1])
        P.append(prim('cube', 'brake3', M['TailLight'], loc=(0, B.y(0.035) - 0.125, m['roof'] - 0.002), scale=(0.18, 0.012, 0.008)))
    if s.get('wing'):
        (x, y, z), m = surf(B, 0.04, 10)
        wz = m['belt'] + 0.2
        wing = prim('cube', 'wing', M['Trim'], loc=(0, yR + 0.22, wz), rot=(-0.12, 0, 0), scale=(W * 0.44, 0.13, 0.016), bevel=0.012)
        P.append(wing)
        for sx in (-1, 1):
            P.append(prim('cube', 'wingend', M['Trim'], loc=(sx * W * 0.44, yR + 0.22, wz - 0.03), scale=(0.008, 0.16, 0.07), bevel=0.004))
            P.append(prim('cube', 'wingleg', M['Trim'], loc=(sx * W * 0.28, yR + 0.24, wz - 0.08), rot=(0.3, 0, 0), scale=(0.015, 0.06, 0.08), bevel=0.005))
        # боковые воздухозаборники
        for sx in (-1, 1):
            (xs, ys, zs), _ = surf(B, 0.36 - 0.02, 3.6)
            P.append(prim('cube', 'sidevent', M['Plastic'], loc=(sx * (xs - 0.005), ys, zs), rot=(0, 0, 0), scale=(0.02, 0.2, 0.06), bevel=0.02))
    if s.get('scoop'):
        (x, y, z), m = surf(B, 0.83, 10)
        sc = prim('cube', 'scoop', M['Paint'], loc=(0, y, z + 0.035), rot=(0.06, 0, 0), scale=(0.3, 0.36, 0.05), bevel=0.04)
        flat_uv(sc)
        P.append(sc)
        P.append(prim('cube', 'scoopin', M['Plastic'], loc=(0, y + 0.33, z + 0.05), scale=(0.24, 0.03, 0.03), bevel=0.01))
    if s.get('stripes'):
        segs, cur = [], None
        for i in range(401):
            t = 0.012 + (0.976 * i / 400)
            ok = B.c(t) < 0.02 or B.c(t) > s.get('roofc', 0.9) + 0.01
            if ok and cur is None:
                cur = t
            if (not ok or i == 400) and cur is not None:
                if t - cur > 0.03:
                    segs.append((cur, t - 0.004))
                cur = None
        for a0, a1 in segs:
            P.append(shell('stripes', B, M['Stripe'], a0, a1, 9.15, 9.55, off=0.004, nt=max(2, int((a1 - a0) * 60)), nk=1))
    if s.get('bed'):
        t0, t1 = s['bed']
        # ограждение кузова (борта сверху) и задний борт
        for sx in (-1, 1):
            (x0, y0, z0), m0 = surf(B, t0, 5.5)
            (x1, y1, z1), m1 = surf(B, t1, 5.5)
            P.append(prim('cube', 'bedrail', M['Trim'], loc=(sx * (x0 - 0.04), (y0 + y1) / 2, z0 + 0.03), scale=(0.05, (y1 - y0) / 2, 0.018), bevel=0.01))
        P.append(prim('cube', 'tgbadge', M['Chrome'], loc=(0, yR - 0.01, beltR - 0.15), scale=(0.25, 0.01, 0.03)))
        # стоп-сигнал на кабине
        (x, y, z), m = surf(B, 0.43, 10)
        P.append(prim('cube', 'brake3', M['TailLight'], loc=(0, B.y(0.428), m['roof'] - 0.04), scale=(0.15, 0.01, 0.015)))
    if door_parts:
        hardware = join(door_parts, 'door_hardware')
        hardware.parent = pivot
        hardware.location -= pivot.location
    det = join(P, 'details')
    det.parent = root
    smooth(det, 50)
    return det


def interior(B, M, root):
    s = B.s
    P = []
    # кабина: участок, где c > 0.6
    ts = [i / 200 for i in range(201)]
    cab = [t for t in ts if B.c(t) > 0.5]
    if not cab:
        return
    tf = max(cab)
    tr = min(cab)
    w0, w1 = s['win']
    yf = B.y(tf) - 0.05
    yr = B.y(max(tr, s['bed'][1] + 0.01) if s.get('bed') else tr) + 0.05
    if s.get('vanwin'):
        yr = B.y(w0) - 0.05
    _, _, mf = B.ring(tf)
    zb = min(B.f['bottom'](0.5), mf['zb'])
    belt = B.f['belt']((tf + tr) / 2)
    roof = belt + B.f['cab']((tf + tr) / 2)
    wi = min(B.ring(t)[2]['w'] for t in (tr, (tr + tf) / 2, tf)) * 0.86
    floor = zb + 0.1
    # ванна салона (нормали внутрь)
    bm = bmesh.new()
    v = lambda x, y, z: bm.verts.new((x, y, z))
    zt = belt - 0.015
    c = [v(-wi, yr, floor), v(wi, yr, floor), v(wi, yf, floor), v(-wi, yf, floor),
         v(-wi, yr, zt), v(wi, yr, zt), v(wi, yf, zt), v(-wi, yf, zt)]
    for f in ((0, 1, 2, 3), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
        if s.get('driver_door') and f == (3, 7, 4, 0):
            # Оставляем проём со стороны водителя свободным.
            for a, b in [(yr, B.y(s['doors'][-2])), (B.y(s['doors'][-1]), yf)]:
                if a < b:
                    bm.faces.new([v(-wi, a, floor), v(-wi, b, floor), v(-wi, b, zt), v(-wi, a, zt)])
            continue
        bm.faces.new([c[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    tub = new_obj('tub', bm, [M['Interior']])
    P.append(tub)
    # панель приборов
    dz = belt + 0.02
    P.append(prim('cube', 'dash', M['Dash'], loc=(0, yf - 0.15, dz - 0.08), scale=(wi, 0.2, 0.11), bevel=0.04))
    seat_h = floor + (0.19 if s.get('driver_door') else 0.28)
    # сиденья: передние (два) и задний диван
    yfs = yf - 0.95
    rows = [(yfs, 'front')]
    if yfs - 0.85 > yr + 0.2 and s.get('seats', 4) > 2 and not s.get('vanwin'):
        rows.append((yfs - 0.82, 'rear'))
    for yy, kind in rows:
        xs = (-wi * 0.48, wi * 0.48) if kind == 'front' else (0,)
        sw = 0.24 if kind == 'front' else wi * 0.85
        for x in xs:
            P.append(prim('cube', 'cush', M['Interior'], loc=(x, yy + 0.05, seat_h), scale=(sw, 0.25, 0.06), bevel=0.04))
            back_h = min(0.3, (roof - 0.12 - seat_h) / 2 - 0.02)
            P.append(prim('cube', 'back', M['Interior'], loc=(x, yy - 0.2, seat_h + back_h + 0.05), rot=(-0.18, 0, 0), scale=(sw, 0.06, back_h), bevel=0.035))
            if kind == 'front':
                P.append(prim('cube', 'headrest', M['Interior'], loc=(x, yy - 0.26, seat_h + back_h * 2 + 0.12), rot=(-0.18, 0, 0), scale=(0.11, 0.045, 0.07), bevel=0.03))
                P.append(prim('cube', 'seat_accent', M['SeatAccent'], loc=(x, yy - 0.263, seat_h + back_h * 0.95),
                              rot=(-0.18, 0, 0), scale=(0.012, 0.008, max(0.08, back_h * 0.62)), bevel=0.006))
    # руль (водитель слева: -X)
    sx = -wi * 0.48
    P.append(prim('torus', 'wheel', M['Dash'], loc=(sx, yf - 0.36, dz + 0.0), rot=(math.pi / 2 - 0.45, 0, 0), major_radius=0.17, minor_radius=0.018, major_segments=20, minor_segments=6))
    P.append(prim('cube', 'spokes', M['Dash'], loc=(sx, yf - 0.36, dz), rot=(-0.45, 0, 0), scale=(0.16, 0.012, 0.025)))
    P.append(prim('cyl', 'column', M['Dash'], loc=(sx, yf - 0.25, dz - 0.05), rot=(math.pi / 2 - 0.45, 0, 0), vertices=8, radius=0.03, depth=0.2))
    # Обновлённая приборная панель: цифровая приборка, мультимедиа и центральная консоль.
    P.append(prim('cube', 'instrument_cluster', M['Dash'], loc=(sx, yf - 0.13, dz + 0.025),
                  scale=(0.16, 0.025, 0.06), bevel=0.018))
    P.append(prim('cube', 'instrument_screen', M['Screen'], loc=(sx, yf - 0.103, dz + 0.025),
                  scale=(0.13, 0.006, 0.038), bevel=0.006))
    P.append(prim('cube', 'infotainment_frame', M['Trim'], loc=(0, yf - 0.27, dz - 0.005),
                  scale=(0.14, 0.026, 0.065), bevel=0.018))
    P.append(prim('cube', 'infotainment_screen', M['Screen'], loc=(0, yf - 0.241, dz - 0.005),
                  scale=(0.11, 0.006, 0.043), bevel=0.005))
    for k in (-1, 0, 1):
        P.append(prim('cube', 'dash_vent', M['Chrome'], loc=(k * 0.07, yf - 0.18, dz - 0.078),
                      scale=(0.024, 0.006, 0.008), bevel=0.003))
    y_console = yfs + 0.25
    P.append(prim('cube', 'center_console', M['Dash'], loc=(0, y_console, floor + 0.13),
                  scale=(0.13, 0.30, 0.07), bevel=0.035))
    P.append(prim('cyl', 'gear_stick', M['Chrome'], loc=(0, y_console + 0.04, floor + 0.24),
                  rot=(0.16, 0, 0), vertices=10, radius=0.014, depth=0.14))
    P.append(prim('sphere', 'gear_knob', M['Trim'], loc=(0, y_console + 0.04, floor + 0.31),
                  scale=(0.034, 0.034, 0.026), segments=12, ring_count=8))
    P.append(prim('cube', 'rear_view_mirror', M['Chrome'], loc=(0, yf - 0.02, dz + 0.12),
                  scale=(0.10, 0.018, 0.025), bevel=0.01))
    ob = join(P, 'interior')
    ob.parent = root
    smooth(ob, 40)


def car(name, base, extra=None):
    reset()
    s = SPECS[base]
    M = mats(s)
    B = Body(s)
    M['Paint'] = tex_mat('Paint', panel_texture(B, name), color=hexcol('#b8202a'), metal=0.55, rough=0.3, coat=1.0)
    M['Stripe'] = material('Stripe', hexcol('#f2f2f0'), metal=0.2, rough=0.3, coat=1.0)
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    body, outer = build_body('body', B, M)
    body.parent = root
    pivot = hinge_door(outer, B, M, root) if outer else None
    details(B, M, base if name not in ('taxi', 'police') else name, root, pivot)
    interior(B, M, root)
    add_wheels(s, B, M, root)
    if extra:
        extra(B, M, root)
    root.rotation_euler = (0, 0, math.pi)
    objs = [root] + list(root.children_recursive)
    export(os.path.join(ROOT, 'cars', name + '.glb'), objs)


def coastal_details(B, M, root):
    """Навесное оборудование для трёх машин, объединённое для мобильного рендера."""
    parts = []
    def box(mat, loc, half, bevel=0.008, rot=(0, 0, 0)):
        part = prim('cube', 'trim', M[mat], loc=loc, scale=half, rot=rot, bevel=bevel)
        if mat == 'Paint':
            flat_uv(part)
        parts.append(part)

    def spot(x, y, z, r):
        for mat, radius, dy, depth in [('Trim', r, 0, 0.10), ('Chrome', r * 0.93, 0.047, 0.02),
                                       ('HeadLight', r * 0.79, 0.06, 0.014)]:
            parts.append(prim('cyl', 'spot', M[mat], (x, y + dy, z), (math.pi / 2, 0, 0),
                              vertices=20, radius=radius, depth=depth))

    if root.name == 'roadster':
        # Рамка ветрового стекла и защитные дуги за обоими креслами.
        z = B.ring(0.55)[1][10][1]
        box('Chrome', (0, B.y(0.55), z), (0.685, 0.022, 0.019))
        box('Interior', (0, -0.844, 0.646), (0.803, 0.088, 0.211), 0.033)
        box('Trim', (0, -0.85, 0.856), (0.81, 0.081, 0.022), 0.017)
        for side in (-1, 1):
            x = side * 0.37
            for k in (-1, 1):
                parts.append(prim('cyl', 'hoop', M['Chrome'], (x + k * 0.155, -0.80, 0.99),
                                  vertices=10, radius=0.026, depth=0.38))
            parts.append(prim('torus', 'hoop_top', M['Chrome'], (x, -0.80, 1.16),
                              (math.pi / 2, 0, 0), major_radius=0.155, minor_radius=0.026,
                              major_segments=24, minor_segments=8))
            box('Interior', (side * 0.37, -0.77, 0.955), (0.15, 0.043, 0.105), 0.04)
            box('Chrome', (side * 0.496, -2.078, 0.412), (0.215, 0.045, 0.032))
        for i in range(5):
            parts.append(shell('vent', B, M['Trim'], 0.738 + i * 0.017, 0.746 + i * 0.017,
                               8.10, 8.79, nt=2, nk=2))
    elif root.name == 'rally':
        box('Trim', (0, -1.775, 1.635), (0.864, 0.147, 0.025), rot=(-0.17, 0, 0))
        for side in (-1, 1):
            box('Paint', (side * 0.656, -1.742, 1.542), (0.034, 0.11, 0.102))
            box('Trim', (side * 0.852, -1.77, 1.62), (0.018, 0.155, 0.076))
            for wy in B.wheels_y:
                box('SeatAccent', (side * 0.81, wy - 0.40, 0.237), (0.128, 0.015, 0.126))
        box('Paint', (0, 1.21, 0.962), (0.30, 0.207, 0.05), 0.038, (-0.085, 0, 0))
        box('Plastic', (0, 1.407, 0.962), (0.25, 0.016, 0.023))
        box('Trim', (0, 2.065, 0.525), (0.466, 0.041, 0.055))
        for k in (-3, -1, 1, 3):
            spot(k * 0.108, 2.115, 0.567, 0.098)
    elif root.name == 'safari':
        # Экспедиционная корзина, два кофра со стяжками, свет на крыше и запаска.
        for side in (-1, 1):
            box('Trim', (0.695 * side, -0.61, 2.018), (0.022, 1.11, 0.062))
            box('Trim', (side * 1.002, 0, 0.41), (0.093, 0.925, 0.042))
            for y in (-1.50, 0.29):
                box('Trim', (side * 0.62, y, 1.91), (0.04, 0.052, 0.082))
            box('Housing', (side * 0.32, -0.84, 2.081), (0.276, 0.61, 0.13), 0.048)
            for y in (-1.21, -0.47):
                box('Indicator', (side * 0.32, y, 2.084), (0.282, 0.023, 0.135), 0.016)
        for i in range(7):
            box('Trim', (0, -1.67 + i * 0.35, 1.974), (0.694, 0.028, 0.025))
        for k in (-3, -1, 1, 3):
            spot(k * 0.173, 0.47, 2.087, 0.102)
        box('Trim', (0, -2.31, 1.135), (0.19, 0.079, 0.16))
        spare = bpy.data.objects.new('spare', bpy.data.objects['wheel_RR_spin'].data)
        bpy.context.collection.objects.link(spare)
        spare.parent = root
        spare.location = (0, -2.437, 1.134)
        spare.rotation_euler.z = -math.pi / 2
    equipment = join(parts, 'equipment')
    equipment.parent = root


def m5f90_extra(B, M, root):
    """BMW M5 F90 cues: twin kidney grille, M-style bumper, fender vents and rear diffuser."""
    P = []
    M['M5Frame'] = material('M5Frame', hexcol('#555a60'), metal=0.85, rough=0.24)
    M['M5Black'] = material('M5Black', hexcol('#090b0f'), metal=0.35, rough=0.34)
    M['M5Slat'] = material('M5Slat', hexcol('#252a30'), metal=0.7, rough=0.28)
    M['M5AccentBlue'] = material('M5AccentBlue', hexcol('#2775c9'), metal=0.35, rough=0.36)
    M['M5AccentRed'] = material('M5AccentRed', hexcol('#d52e3a'), metal=0.25, rough=0.38)
    L, W = B.L, B.W
    yF, yR = L / 2, -L / 2
    _, _, front = B.ring(0.985)
    _, _, rear = B.ring(0.015)
    grille_z = front['belt'] - 0.12
    for cx in (-0.132, 0.132):
        P.append(prim('cube', 'm5_kidney_frame', M['M5Frame'], loc=(cx, yF + 0.047, grille_z), scale=(0.112, 0.025, 0.122), bevel=0.025))
        P.append(prim('cube', 'm5_kidney_inner', M['M5Black'], loc=(cx, yF + 0.075, grille_z), scale=(0.097, 0.012, 0.106), bevel=0.018))
        for k in range(5):
            x = cx + (k - 2) * 0.034
            P.append(prim('cube', 'm5_kidney_slat', M['M5Slat'], loc=(x, yF + 0.091, grille_z), scale=(0.006, 0.006, 0.089), bevel=0.003))
    P.append(prim('cube', 'm5_grille_badge', M['Chrome'], loc=(0, yF + 0.056, grille_z), scale=(0.022, 0.012, 0.032), bevel=0.006))
    for sx in (-1, 1):
        P.append(prim('cube', 'm5_side_intake', M['M5Black'], loc=(sx * 0.59, yF + 0.018, front['zb'] + 0.155), scale=(0.115, 0.028, 0.065), bevel=0.026))
        P.append(prim('cube', 'm5_intake_fin', M['M5Frame'], loc=(sx * 0.59, yF + 0.049, front['zb'] + 0.155), scale=(0.006, 0.007, 0.047), bevel=0.003))
    hood_y, _, hood_meta = B.ring(0.875)
    hood_z = hood_meta['belt'] + 0.035
    for sx in (-1, 1):
        P.append(prim('cube', 'm5_hood_crease', M['M5Frame'], loc=(sx * 0.34, hood_y, hood_z), rot=(0, 0, 0.015 * sx), scale=(0.009, 0.47, 0.006), bevel=0.004))
    for sx in (-1, 1):
        (gx, gy, gz), _ = surf(B, 0.80, 5.35)
        P.append(prim('cube', 'm5_fender_vent', M['M5Black'], loc=(sx * (gx + 0.012), gy, gz + 0.018), scale=(0.012, 0.105, 0.036), bevel=0.008))
        P.append(prim('cube', 'm5_vent_blue', M['M5AccentBlue'], loc=(sx * (gx + 0.027), gy - 0.018, gz + 0.015), scale=(0.004, 0.018, 0.009)))
        P.append(prim('cube', 'm5_vent_red', M['M5AccentRed'], loc=(sx * (gx + 0.027), gy + 0.008, gz + 0.015), scale=(0.004, 0.018, 0.009)))
    P.append(prim('cube', 'm5_trunk_lip', M['M5Black'], loc=(0, B.y(0.045), rear['belt'] + 0.025), rot=(-0.10, 0, 0), scale=(0.58, 0.065, 0.018), bevel=0.012))
    P.append(prim('cube', 'm5_rear_diffuser', M['M5Black'], loc=(0, yR - 0.025, rear['zb'] + 0.085), scale=(0.66, 0.045, 0.052), bevel=0.018))
    for x in (-0.42, -0.21, 0.0, 0.21, 0.42):
        P.append(prim('cube', 'm5_diffuser_fin', M['M5Frame'], loc=(x, yR - 0.065, rear['zb'] + 0.085), scale=(0.008, 0.035, 0.043), bevel=0.003))
    for ob in P:
        ob.parent = root


def taxi_extra(B, M, root):
    s = B.s
    t = 0.47
    (x, y, z), m = surf(B, t, 10)
    M['TaxiSign'] = material('TaxiSign', hexcol('#ffe27a'), rough=0.3, emit=hexcol('#ffc800'), emit_strength=0.8)
    base = prim('cube', 'taxibase', M['Trim'], loc=(0, y, m['roof'] + 0.03), scale=(0.3, 0.13, 0.02), bevel=0.01)
    sign = prim('cube', 'taxisign', M['TaxiSign'], loc=(0, y, m['roof'] + 0.11), scale=(0.28, 0.1, 0.07), bevel=0.03)
    chk = tex_mat('Checker', cartex.checker_tex(os.path.join(TEX, 'checker.png')), rough=0.4, coat=1.0)
    stripe = shell('checker', B, chk, s['doors'][0] - 0.02, s['doors'][-1] + 0.02, 3.55, 3.85, off=0.005, nt=1, nk=1)
    for o in (base, sign, stripe):
        o.parent = root


def police_extra(B, M, root):
    s = B.s
    t = 0.46
    (x, y, z), m = surf(B, t, 10)
    zr = m['roof']
    M['SirenRed'] = material('SirenRed', hexcol('#ff1010'), rough=0.2, emit=hexcol('#ff0000'), emit_strength=1.0)
    M['SirenBlue'] = material('SirenBlue', hexcol('#1040ff'), rough=0.2, emit=hexcol('#0030ff'), emit_strength=1.0)
    parts = []
    parts.append(prim('cube', 'lightbar', M['Trim'], loc=(0, y, zr + 0.035), scale=(0.6, 0.13, 0.025), bevel=0.01))
    for k in range(3):
        parts.append(prim('cube', 'sirenR', M['SirenRed'], loc=(-0.12 - k * 0.16, y, zr + 0.09), scale=(0.07, 0.11, 0.04), bevel=0.015))
        parts.append(prim('cube', 'sirenB', M['SirenBlue'], loc=(0.12 + k * 0.16, y, zr + 0.09), scale=(0.07, 0.11, 0.04), bevel=0.015))
    parts.append(prim('cube', 'sirenmid', M['Chrome'], loc=(0, y, zr + 0.09), scale=(0.05, 0.1, 0.035), bevel=0.01))
    for sx in (-1, 1):
        parts.append(prim('cube', 'pushbar', M['Plastic'], loc=(sx * 0.3, B.L / 2 + 0.1, 0.62), scale=(0.035, 0.03, 0.22), bevel=0.01))
    parts.append(prim('cube', 'pushbarh', M['Plastic'], loc=(0, B.L / 2 + 0.1, 0.72), scale=(0.34, 0.03, 0.03), bevel=0.01))
    parts.append(prim('cube', 'pushbarh2', M['Plastic'], loc=(0, B.L / 2 + 0.1, 0.5), scale=(0.34, 0.03, 0.03), bevel=0.01))
    # прожектор у стойки
    (xm, ym, zm), _ = surf(B, s['win'][1] - 0.02, 7.5)
    parts.append(prim('cyl', 'spot', M['Chrome'], loc=(-(xm + 0.06), ym, zm), rot=(math.pi / 2, 0, 0), vertices=12, radius=0.05, depth=0.1))
    d = join(parts, 'police')
    d.parent = root
    smooth(d, 50)
    pt = tex_mat('PoliceDoor', cartex.police_tex(os.path.join(TEX, 'police.png')), rough=0.3, coat=1.0)
    doors = shell('doorpanel', B, pt, s['doors'][0] + 0.004, s['doors'][-1] - 0.004, 2.3, 4.55, off=0.005, nt=16, nk=6)
    doors.parent = root


# ---------- двухколёсные ----------
def two_wheel(M, nm, y, R, width, root, design='m10'):
    e = bpy.data.objects.new(nm, None)
    bpy.context.collection.objects.link(e)
    e.location = (0, y, R)
    e.parent = root
    s = dict(R=R, tw=width, rim=design)
    w = wheel_mesh(s, M, nm + '_spin', both=True)
    # симметричный диск: зеркальная копия спиц внутрь
    w.parent = e
    w.location = (-width * 0.0, 0, 0)
    return e


def scooter():
    reset()
    s = dict(rimcol='#b9bec5')
    M = mats(s)
    M['Paint'] = material('Paint', hexcol('#d0a020'), metal=0.4, rough=0.3, coat=1.0)
    root = bpy.data.objects.new('scooter', None)
    bpy.context.collection.objects.link(root)
    P = []
    P.append(prim('cube', 'deck', M['Plastic'], loc=(0, -0.02, 0.33), scale=(0.16, 0.36, 0.035), bevel=0.025))
    P.append(prim('cube', 'floor', M['Trim'], loc=(0, 0.0, 0.37), scale=(0.15, 0.3, 0.01)))
    rb = prim('sphere', 'rearbody', M['Paint'], loc=(0, -0.42, 0.56), scale=(0.21, 0.44, 0.2), segments=24, ring_count=14)
    P.append(rb)
    P.append(prim('cube', 'sidepanel', M['Trim'], loc=(0, -0.42, 0.47), scale=(0.215, 0.36, 0.02), bevel=0.01))
    P.append(prim('cube', 'seat', M['Interior'], loc=(0, -0.34, 0.78), scale=(0.15, 0.34, 0.055), bevel=0.05))
    P.append(prim('cube', 'rack', M['Chrome'], loc=(0, -0.78, 0.76), scale=(0.12, 0.09, 0.01), bevel=0.005))
    sh = prim('cube', 'shield', M['Paint'], loc=(0, 0.42, 0.64), rot=(0.25, 0, 0), scale=(0.21, 0.07, 0.33), bevel=0.06)
    P.append(sh)
    P.append(prim('cube', 'legshield', M['Trim'], loc=(0, 0.33, 0.6), rot=(0.25, 0, 0), scale=(0.17, 0.02, 0.26), bevel=0.02))
    P.append(prim('cyl', 'stem', M['Chrome'], loc=(0, 0.5, 0.86), rot=(-0.3, 0, 0), vertices=10, radius=0.03, depth=0.55))
    P.append(prim('cube', 'headset', M['Paint'], loc=(0, 0.56, 1.06), scale=(0.17, 0.08, 0.06), bevel=0.04))
    P.append(prim('cube', 'dashpod', M['Dash'], loc=(0, 0.53, 1.12), rot=(-0.5, 0, 0), scale=(0.08, 0.04, 0.02), bevel=0.01))
    P.append(prim('cyl', 'bar', M['Chrome'], loc=(0, 0.56, 1.1), rot=(0, math.pi / 2, 0), vertices=10, radius=0.018, depth=0.62))
    for sx in (-1, 1):
        P.append(prim('cyl', 'grip', M['Plastic'], loc=(sx * 0.29, 0.56, 1.1), rot=(0, math.pi / 2, 0), vertices=10, radius=0.026, depth=0.1))
        P.append(prim('cyl', 'mirstem', M['Chrome'], loc=(sx * 0.2, 0.55, 1.2), rot=(0, sx * 0.3, 0), vertices=6, radius=0.007, depth=0.2))
        P.append(prim('sphere', 'mirror', M['Trim'], loc=(sx * 0.24, 0.55, 1.3), scale=(0.055, 0.012, 0.035), segments=10, ring_count=6))
        P.append(prim('cube', 'ind', M['Indicator'], loc=(sx * 0.16, 0.6, 1.06), scale=(0.025, 0.02, 0.015)))
    P.append(prim('sphere', 'lamp', M['HeadLight'], loc=(0, 0.62, 1.04), scale=(0.075, 0.035, 0.05), segments=14, ring_count=8))
    P.append(prim('sphere', 'tail', M['TailLight'], loc=(0, -0.85, 0.62), scale=(0.08, 0.03, 0.035), segments=12, ring_count=6))
    P.append(prim('cube', 'fender', M['Paint'], loc=(0, 0.62, 0.45), rot=(0.4, 0, 0), scale=(0.07, 0.2, 0.025), bevel=0.02))
    P.append(prim('cube', 'rearfender', M['Plastic'], loc=(0, -0.7, 0.4), rot=(-0.6, 0, 0), scale=(0.07, 0.14, 0.02), bevel=0.01))
    P.append(prim('cyl', 'exh', M['Chrome'], loc=(0.14, -0.55, 0.28), rot=(math.pi / 2 - 0.1, 0, 0), vertices=12, radius=0.045, depth=0.35))
    P.append(prim('cube', 'plate', M['Plate'], loc=(0, -0.88, 0.48), rot=(0.3, 0, 0), scale=(0.1, 0.005, 0.05)))
    body = join(P, 'body')
    body.parent = root
    smooth(body, 45)
    for nm, y in (('wheel_F', 0.62), ('wheel_R', -0.55)):
        two_wheel(M, nm, y, 0.23, 0.11, root, 's5')
    root.rotation_euler = (0, 0, math.pi)
    export(os.path.join(ROOT, 'cars', 'scooter.glb'), [root] + list(root.children_recursive))


def moto():
    """Мотоцикл (спортбайк): обтекатель, бак, двигатель, вилка, маятник"""
    reset()
    M = mats(dict(rimcol='#24262a', caliper='#c0281e'))
    M['Paint'] = material('Paint', hexcol('#b8202a'), metal=0.55, rough=0.3, coat=1.0)
    root = bpy.data.objects.new('moto', None)
    bpy.context.collection.objects.link(root)
    P = []
    # рама и двигатель
    P.append(prim('cube', 'engine', M['Housing'], loc=(0, 0.05, 0.42), scale=(0.16, 0.22, 0.17), bevel=0.05))
    P.append(prim('cube', 'cyl', M['Chrome'], loc=(0, 0.16, 0.6), rot=(0.4, 0, 0), scale=(0.15, 0.08, 0.1), bevel=0.03))
    P.append(prim('cube', 'frame', M['Housing'], loc=(0, 0.1, 0.72), rot=(-0.25, 0, 0), scale=(0.13, 0.4, 0.04), bevel=0.02))
    # бак
    P.append(prim('sphere', 'tank', M['Paint'], loc=(0, 0.12, 0.86), scale=(0.18, 0.3, 0.13), segments=22, ring_count=12))
    # обтекатель
    P.append(prim('sphere', 'fairing', M['Paint'], loc=(0, 0.55, 0.8), rot=(0.4, 0, 0), scale=(0.16, 0.26, 0.17), segments=20, ring_count=10))
    P.append(prim('cube', 'sidefair', M['Paint'], loc=(0, 0.35, 0.55), rot=(0.3, 0, 0), scale=(0.19, 0.25, 0.16), bevel=0.08))
    P.append(prim('cube', 'belly', M['Trim'], loc=(0, 0.1, 0.27), scale=(0.15, 0.25, 0.05), bevel=0.04))
    P.append(prim('sphere', 'screen', M['Glass'], loc=(0, 0.6, 0.96), rot=(-0.7, 0, 0), scale=(0.13, 0.02, 0.12), segments=14, ring_count=8))
    for sx in (-1, 1):
        P.append(prim('cube', 'hl', M['HeadLight'], loc=(sx * 0.06, 0.79, 0.8), rot=(0.4, 0, sx * 0.3), scale=(0.045, 0.02, 0.022), bevel=0.01))
        P.append(prim('cube', 'mirror', M['Trim'], loc=(sx * 0.24, 0.7, 0.98), scale=(0.06, 0.02, 0.03), bevel=0.01))
        P.append(prim('cube', 'ind', M['Indicator'], loc=(sx * 0.2, 0.76, 0.86), scale=(0.025, 0.02, 0.012)))
        P.append(prim('cyl', 'clipon', M['Chrome'], loc=(sx * 0.18, 0.55, 0.92), rot=(0, math.pi / 2, 0.2 * sx), vertices=8, radius=0.016, depth=0.16))
        P.append(prim('cube', 'peg', M['Chrome'], loc=(sx * 0.17, -0.2, 0.38), scale=(0.05, 0.02, 0.015)))
        # вилка
        P.append(prim('cyl', 'fork', M['Chrome'], loc=(sx * 0.08, 0.72, 0.55), rot=(-0.42, 0, 0), vertices=10, radius=0.025, depth=0.6))
        # маятник
        P.append(prim('cube', 'swing', M['Housing'], loc=(sx * 0.08, -0.32, 0.36), rot=(0.12, 0, 0), scale=(0.02, 0.32, 0.04), bevel=0.01))
    # сиденье и хвост
    P.append(prim('cube', 'seat', M['Interior'], loc=(0, -0.2, 0.8), rot=(-0.12, 0, 0), scale=(0.14, 0.24, 0.04), bevel=0.035))
    P.append(prim('cube', 'tail', M['Paint'], loc=(0, -0.48, 0.86), rot=(-0.25, 0, 0), scale=(0.1, 0.22, 0.055), bevel=0.04))
    P.append(prim('cube', 'taillight', M['TailLight'], loc=(0, -0.7, 0.93), rot=(-0.25, 0, 0), scale=(0.06, 0.01, 0.018)))
    P.append(prim('cube', 'plate', M['Plate'], loc=(0, -0.78, 0.68), rot=(0.4, 0, 0), scale=(0.09, 0.005, 0.045)))
    P.append(prim('cyl', 'exh', M['Chrome'], loc=(0.14, -0.4, 0.5), rot=(math.pi / 2 - 0.35, 0, 0), vertices=14, radius=0.055, depth=0.42))
    P.append(prim('cyl', 'exhtip', M['Plastic'], loc=(0.14, -0.6, 0.575), rot=(math.pi / 2 - 0.35, 0, 0), vertices=14, radius=0.045, depth=0.02))
    P.append(prim('cube', 'ffender', M['Paint'], loc=(0, 0.82, 0.62), rot=(0.4, 0, 0), scale=(0.07, 0.17, 0.02), bevel=0.015))
    body = join(P, 'body')
    body.parent = root
    smooth(body, 45)
    for nm, y in (('wheel_F', 0.86), ('wheel_R', -0.62)):
        two_wheel(M, nm, y, 0.31, 0.17, root, 'y5')
    root.rotation_euler = (0, 0, math.pi)
    export(os.path.join(ROOT, 'cars', 'moto.glb'), [root] + list(root.children_recursive))


ALL = {
    'roadster': lambda: car('roadster', 'roadster', coastal_details),
    'rally': lambda: car('rally', 'rally', coastal_details),
    'safari': lambda: car('safari', 'safari', coastal_details),
    'sedan': lambda: car('sedan', 'sedan'),
    'hatch': lambda: car('hatch', 'hatch'),
    'suv': lambda: car('suv', 'suv'),
    'muscle': lambda: car('muscle', 'muscle'),
    'sport': lambda: car('sport', 'sport'),
    'van': lambda: car('van', 'van'),
    'pickup': lambda: car('pickup', 'pickup'),
    'lux': lambda: car('lux', 'lux'),
    'm5f90': lambda: car('m5f90', 'm5f90', m5f90_extra),
    'taxi': lambda: car('taxi', 'taxi', taxi_extra),
    'police': lambda: car('police', 'police', police_extra),
    'scooter': scooter,
    'moto': moto,
}

if __name__ == '__main__':
    # Blender passes command-line arguments after `--`; allow direct and CI invocation.
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    names = [n for n in args if n in ALL] or list(ALL)
    unknown = [n for n in args if n not in ALL]
    if unknown:
        raise SystemExit('Unknown car model(s): ' + ', '.join(unknown))
    for n in names:
        print('Building Vexorium vehicle:', n, flush=True)
        ALL[n]()
