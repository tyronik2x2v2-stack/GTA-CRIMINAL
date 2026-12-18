# Уличные объекты для города. Каждый объект — отдельный узел верхнего уровня в props.glb.
# Запуск: python3 tools/blender/props.py
import bpy
import math
import os
import random
import sys
sys.path.insert(0, os.path.dirname(__file__))
from common import reset, material, hexcol, prim, join, smooth, export, ROOT

random.seed(3)


def M():
    return {
        'metal': material('PoleMetal', hexcol('#3b4046'), metal=0.8, rough=0.45),
        'steel': material('Steel', hexcol('#9aa1a8'), metal=0.9, rough=0.35),
        'lamp': material('LampGlow', hexcol('#fff3d0'), rough=0.2, emit=hexcol('#ffd27a'), emit_strength=0.0),
        'bark': material('Bark', hexcol('#4a3424'), rough=0.95),
        'leaf': material('Leaves', hexcol('#3f6b2c'), rough=0.85),
        'leaf2': material('Leaves2', hexcol('#55803a'), rough=0.85),
        'wood': material('Wood', hexcol('#8a5a34'), rough=0.7),
        'green': material('BinGreen', hexcol('#2f5a3a'), metal=0.4, rough=0.5),
        'red': material('HydrantRed', hexcol('#b81e1e'), metal=0.3, rough=0.45),
        'yellow': material('Yellow', hexcol('#e8b20e'), rough=0.5),
        'glass': material('ShelterGlass', hexcol('#9fb7c4'), rough=0.05, metal=0.0),
        'white': material('WhitePaint', hexcol('#e8e8e8'), rough=0.5),
        'dark': material('DarkPlastic', hexcol('#1d1f22'), rough=0.6),
        'tl_r': material('TL_Red', hexcol('#ff2a2a'), emit=hexcol('#ff1a1a'), emit_strength=1.0),
        'tl_y': material('TL_Yellow', hexcol('#55440f'), rough=0.3),
        'tl_g': material('TL_Green', hexcol('#0f4422'), rough=0.3),
        'concrete': material('Concrete', hexcol('#9c978e'), rough=0.9),
        'pump': material('PumpRed', hexcol('#c62828'), metal=0.2, rough=0.4),
        'ad': material('AdPanel', hexcol('#f0e6c8'), emit=hexcol('#fff0cc'), emit_strength=0.4),
        'tank': material('TankWood', hexcol('#6b4a30'), rough=0.85),
        'orange': material('Orange', hexcol('#ff6a00'), rough=0.5),
    }


def group(name, parts):
    ob = join(parts, name)
    # точка опоры — у земли в начале координат
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def streetlight(m):
    p = [prim('cyl', 'pole', m['metal'], loc=(0, 0, 3.5), vertices=10, radius=0.09, depth=7)]
    p.append(prim('cyl', 'base', m['metal'], loc=(0, 0, 0.3), vertices=10, radius=0.16, depth=0.6))
    # изогнутый кронштейн
    for i in range(8):
        a = i / 8 * math.pi / 2
        p.append(prim('cyl', 'arm', m['metal'], loc=(0, 0.6 * (1 - math.cos(a)) + i * 0.12, 7 + math.sin(a) * 0.5), rot=(math.pi / 2 - a * 0.6, 0, 0), vertices=8, radius=0.06, depth=0.3))
    p.append(prim('cube', 'head', m['metal'], loc=(0, 1.75, 7.45), scale=(0.22, 0.45, 0.08), bevel=0.04))
    p.append(prim('cube', 'glow', m['lamp'], loc=(0, 1.75, 7.38), scale=(0.17, 0.38, 0.02)))
    return group('streetlight', p)


def traffic_light(m):
    p = [prim('cyl', 'pole', m['metal'], loc=(0, 0, 3), vertices=10, radius=0.11, depth=6)]
    p.append(prim('cyl', 'arm', m['metal'], loc=(0, 2.5, 5.6), rot=(math.pi / 2, 0, 0), vertices=8, radius=0.07, depth=5))
    for y in (2.2, 4.6):
        p.append(prim('cube', 'box', m['dark'], loc=(0, y, 4.95), scale=(0.18, 0.16, 0.5), bevel=0.03))
        for k, mt in enumerate((m['tl_r'], m['tl_y'], m['tl_g'])):
            p.append(prim('cyl', 'lamp', mt, loc=(-0.17, y, 5.25 - k * 0.3), rot=(0, math.pi / 2, 0), vertices=12, radius=0.1, depth=0.03))
            p.append(prim('cube', 'visor', m['dark'], loc=(-0.24, y, 5.35 - k * 0.3), scale=(0.08, 0.12, 0.01)))
    p.append(prim('cube', 'ped', m['dark'], loc=(0, -0.2, 2.6), scale=(0.15, 0.12, 0.22), bevel=0.02))
    return group('trafficlight', p)


def tree(m, name, seed, h=5.5):
    random.seed(seed)
    p = [prim('cone', 'trunk', m['bark'], loc=(0, 0, h * 0.4), vertices=8, radius1=0.28, radius2=0.12, depth=h * 0.8)]
    for i in range(3):
        a = random.uniform(0, 6.28)
        p.append(prim('cyl', 'branch', m['bark'], loc=(math.cos(a) * 0.5, math.sin(a) * 0.5, h * 0.62), rot=(math.sin(a) * 0.8, -math.cos(a) * 0.8, 0), vertices=6, radius=0.07, depth=1.4))
    for i in range(9):
        a = random.uniform(0, 6.28)
        r = random.uniform(0.3, 1.5)
        s = random.uniform(1.1, 1.7)
        p.append(prim('ico', 'leaf', m['leaf'] if i % 3 else m['leaf2'], loc=(math.cos(a) * r, math.sin(a) * r, h * 0.75 + random.uniform(-0.4, 1.2)),
                      scale=(s, s, s * 0.85), subdivisions=1, radius=1))
    ob = group(name, p)
    # «растрепать» крону
    for v in ob.data.vertices:
        if v.co.z > h * 0.5:
            v.co.x += random.uniform(-0.12, 0.12)
            v.co.y += random.uniform(-0.12, 0.12)
            v.co.z += random.uniform(-0.12, 0.12)
    return ob


def palm(m):
    p = []
    for i in range(10):
        p.append(prim('cyl', 'seg', m['bark'], loc=(i * 0.04, 0, 0.45 + i * 0.75), vertices=8, radius=0.2 - i * 0.008, depth=0.78))
    top = (0.4, 0, 7.6)
    for k in range(8):
        a = k / 8 * math.pi * 2
        for j in range(4):
            d = 0.6 + j * 0.6
            p.append(prim('cube', 'frond', m['leaf2'], loc=(top[0] + math.cos(a) * d, math.sin(a) * d, top[2] - j * j * 0.08), rot=(0, 0.15 + j * 0.15, a), scale=(0.35, 0.18 - j * 0.03, 0.02)))
    return group('palm', p)


def bench(m):
    p = []
    for k in range(3):
        p.append(prim('cube', 'slat', m['wood'], loc=(0, -0.15 + k * 0.15, 0.48), scale=(0.95, 0.06, 0.025), bevel=0.01))
    for k in range(2):
        p.append(prim('cube', 'back', m['wood'], loc=(0, 0.25, 0.68 + k * 0.17), rot=(-0.15, 0, 0), scale=(0.95, 0.025, 0.06), bevel=0.01))
    for x in (-0.8, 0.8):
        p.append(prim('cube', 'leg', m['metal'], loc=(x, 0, 0.24), scale=(0.03, 0.25, 0.24)))
        p.append(prim('cube', 'arm', m['metal'], loc=(x, 0.05, 0.62), scale=(0.03, 0.22, 0.02)))
    return group('bench', p)


def trashbin(m):
    p = [prim('cyl', 'bin', m['green'], loc=(0, 0, 0.45), vertices=14, radius=0.28, depth=0.9, bevel=0.02)]
    p.append(prim('cyl', 'lid', m['dark'], loc=(0, 0, 0.93), vertices=14, radius=0.3, depth=0.06))
    return group('trashbin', p)


def hydrant(m):
    p = [prim('cyl', 'body', m['red'], loc=(0, 0, 0.35), vertices=12, radius=0.13, depth=0.7)]
    p.append(prim('sphere', 'cap', m['red'], loc=(0, 0, 0.72), segments=12, ring_count=6, radius=0.14))
    p.append(prim('cyl', 'side', m['steel'], loc=(0, 0, 0.45), rot=(0, math.pi / 2, 0), vertices=8, radius=0.05, depth=0.4))
    return group('hydrant', p)


def busstop(m):
    p = [prim('cube', 'roof', m['metal'], loc=(0, 0, 2.6), scale=(2.0, 0.8, 0.06), bevel=0.02)]
    for x in (-1.9, 1.9):
        p.append(prim('cube', 'post', m['metal'], loc=(x, 0.7, 1.3), scale=(0.05, 0.05, 1.3)))
        p.append(prim('cube', 'side', m['glass'], loc=(x, 0.2, 1.3), scale=(0.02, 0.55, 1.1)))
    p.append(prim('cube', 'back', m['glass'], loc=(0, 0.75, 1.35), scale=(1.9, 0.02, 1.1)))
    p.append(prim('cube', 'ad', m['ad'], loc=(1.5, 0.72, 1.3), scale=(0.4, 0.02, 0.8)))
    p.append(prim('cube', 'seat', m['steel'], loc=(-0.3, 0.55, 0.48), scale=(1.2, 0.18, 0.03)))
    p.append(prim('cube', 'sign', m['yellow'], loc=(-2.3, -0.6, 2.4), scale=(0.25, 0.02, 0.25)))
    p.append(prim('cyl', 'signpole', m['metal'], loc=(-2.3, -0.62, 1.2), vertices=8, radius=0.04, depth=2.4))
    return group('busstop', p)


def ac_unit(m):
    p = [prim('cube', 'ac', m['white'], loc=(0, 0, 0.5), scale=(0.9, 0.6, 0.5), bevel=0.03)]
    p.append(prim('cyl', 'fan', m['dark'], loc=(0, 0, 1.01), vertices=16, radius=0.4, depth=0.02))
    return group('acunit', p)


def watertank(m):
    p = [prim('cyl', 'tank', m['tank'], loc=(0, 0, 3.2), vertices=16, radius=1.6, depth=2.8)]
    p.append(prim('cone', 'roof', m['metal'], loc=(0, 0, 5.0), vertices=16, radius1=1.7, radius2=0.1, depth=0.9))
    for k in range(4):
        a = k / 4 * math.pi * 2 + 0.78
        p.append(prim('cyl', 'leg', m['metal'], loc=(math.cos(a) * 1.2, math.sin(a) * 1.2, 0.9), vertices=6, radius=0.08, depth=1.8))
    return group('watertank', p)


def fuelpump(m):
    p = [prim('cube', 'base', m['concrete'], loc=(0, 0, 0.1), scale=(0.9, 0.5, 0.1))]
    p.append(prim('cube', 'body', m['pump'], loc=(0, 0, 1.0), scale=(0.45, 0.3, 0.8), bevel=0.04))
    p.append(prim('cube', 'screen', m['ad'], loc=(0, -0.31, 1.4), scale=(0.3, 0.01, 0.18)))
    for x in (-0.48, 0.48):
        p.append(prim('cube', 'nozzle', m['dark'], loc=(x, 0, 1.1), scale=(0.04, 0.1, 0.15)))
    return group('fuelpump', p)


def barrier(m):
    p = [prim('cube', 'jersey', m['concrete'], loc=(0, 0, 0.4), scale=(1.5, 0.3, 0.4), bevel=0.08)]
    return group('barrier', p)


def cone(m):
    p = [prim('cone', 'cone', m['orange'], loc=(0, 0, 0.38), vertices=12, radius1=0.2, radius2=0.03, depth=0.75)]
    p.append(prim('cube', 'base', m['dark'], loc=(0, 0, 0.02), scale=(0.25, 0.25, 0.02)))
    p.append(prim('cyl', 'band', m['white'], loc=(0, 0, 0.45), vertices=12, radius=0.12, depth=0.1))
    return group('cone', p)


def crate(m):
    p = [prim('cube', 'crate', m['wood'], loc=(0, 0, 0.6), scale=(0.6, 0.6, 0.6), bevel=0.03)]
    for z in (0.15, 1.05):
        p.append(prim('cube', 'plank', m['tank'], loc=(0, 0, z), scale=(0.62, 0.62, 0.05)))
    return group('crate', p)


def planter(m):
    p = [prim('cube', 'box', m['concrete'], loc=(0, 0, 0.3), scale=(0.7, 0.7, 0.3), bevel=0.03)]
    p.append(prim('ico', 'bush', m['leaf2'], loc=(0, 0, 0.8), scale=(0.75, 0.75, 0.5), subdivisions=2, radius=1))
    return group('planter', p)


if __name__ == '__main__':
    reset()
    m = M()
    objs = [streetlight(m), traffic_light(m), tree(m, 'tree1', 1), tree(m, 'tree2', 2, 6.5), tree(m, 'tree3', 5, 4.8), palm(m), bench(m),
            trashbin(m), hydrant(m), busstop(m), ac_unit(m), watertank(m), fuelpump(m), barrier(m), cone(m), crate(m), planter(m)]
    for i, o in enumerate(objs):
        smooth(o, 35)
        o.location = (i * 6, 0, 0)  # разнести для удобства просмотра; в игре позиция задаётся заново
    export(os.path.join(ROOT, 'city', 'props.glb'), objs)
