# Уличные объекты для города. Каждый объект — отдельный узел верхнего уровня в props.glb.
# Запуск: python3 tools/blender/props.py
import bpy
import math
import os
import random
import sys
import tempfile
import bmesh
import mathutils
sys.path.insert(0, os.path.dirname(__file__))
from common import reset, material, hexcol, prim, join, smooth, export, ROOT
import proptex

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


# ---------------- материалы с текстурами ----------------
TEXDIR = tempfile.mkdtemp(prefix='proptex_')


def tex_mat(name, img_path, rough=0.7, metal=0.0, alpha_clip=False, emit=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get('Principled BSDF')
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(img_path)
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if emit:
        nt.links.new(t.outputs['Color'], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = emit
    if alpha_clip:
        # альфа-тест: Alpha > 0.5 -> экспортёр пишет alphaMode MASK
        mth = nt.nodes.new('ShaderNodeMath')
        mth.operation = 'GREATER_THAN'
        mth.inputs[1].default_value = 0.5
        nt.links.new(t.outputs['Alpha'], mth.inputs[0])
        nt.links.new(mth.outputs[0], b.inputs['Alpha'])
    return m


def TM():
    p = lambda n: os.path.join(TEXDIR, n)
    proptex.leaf_tex(p('leaf.png'), 1)
    proptex.billboard_tex(p('billboard.png'))
    proptex.stop_tex(p('stop.png'))
    proptex.oneway_tex(p('oneway.png'))
    proptex.atm_tex(p('atm.png'))
    proptex.police_sign_tex(p('police.png'))
    proptex.newspaper_tex(p('news.png'))
    proptex.cardboard(256, 256, 1).save(p('cardboard.png'))
    return {
        'leafcard': tex_mat('LeafCard', p('leaf.png'), 0.8, alpha_clip=True),
        'billboard': tex_mat('BillboardAd', p('billboard.png'), 0.5, emit=0.6),
        'stop': tex_mat('SignStop', p('stop.png'), 0.4, alpha_clip=True),
        'oneway': tex_mat('SignOneWay', p('oneway.png'), 0.4),
        'atm': tex_mat('AtmPanel', p('atm.png'), 0.3, emit=0.5),
        'police': tex_mat('PoliceSign', p('police.png'), 0.4, emit=0.4),
        'news': tex_mat('NewsBox', p('news.png'), 0.5),
        'cardboard': tex_mat('Cardboard', p('cardboard.png'), 0.95),
        'fire': material('Fire', hexcol('#ff9a2a'), rough=1.0, emit=hexcol('#ff7a1a'), emit_strength=6.0),
        'rust': material('RustMetal', hexcol('#5a3422'), metal=0.6, rough=0.85),
        'dgreen': material('DumpsterGreen', hexcol('#2c4a35'), metal=0.5, rough=0.6),
        'blackp': material('BlackPlastic', hexcol('#111214'), rough=0.5),
        'mattress': material('Mattress', hexcol('#9a9277'), rough=0.95),
        'stain': material('MattressStain', hexcol('#6a5a3a'), rough=1.0),
        'tarp': material('TarpBlue', hexcol('#2b4f8a'), rough=0.8),
        'tarp2': material('TarpGreen', hexcol('#4a5a32'), rough=0.85),
        'chrome': material('Chrome', hexcol('#c9cdd2'), metal=1.0, rough=0.2),
        'redw': material('PoliceRed', hexcol('#c81e1e'), rough=0.5),
        'blue': material('PhoneBlue', hexcol('#1f4f9a'), metal=0.3, rough=0.4),
        'mailblue': material('MailBlue', hexcol('#1d3d7a'), metal=0.3, rough=0.5),
        'awning_r': material('AwningRed', hexcol('#a52a2a'), rough=0.8),
        'awning_w': material('AwningWhite', hexcol('#e8e2d4'), rough=0.8),
        'ash': material('Ash', hexcol('#2a2624'), rough=1.0),
        'chainlink': material('ChainLink', hexcol('#8f969c'), metal=0.8, rough=0.5),
        'bars': material('JailBars', hexcol('#4b4f55'), metal=0.9, rough=0.4),
        'glass2': material('BoothGlass', hexcol('#a9c4d2'), rough=0.05),
    }


def tree2(m, t, name, seed, h=5.5, spread=1.0):
    """Дерево: ствол+ветви, двухцветная крона из шаров и листовых карточек (LeafCard, alphaTest)."""
    random.seed(seed)
    p = [prim('cone', 'trunk', m['bark'], loc=(0, 0, h * 0.35), vertices=8, radius1=0.25, radius2=0.1, depth=h * 0.7)]
    for i in range(4):
        a = i * 1.57 + random.uniform(-0.4, 0.4)
        p.append(prim('cone', 'branch', m['bark'], loc=(math.cos(a) * 0.45, math.sin(a) * 0.45, h * 0.62), rot=(math.sin(a) * 0.9, -math.cos(a) * 0.9, 0), vertices=5, radius1=0.08, radius2=0.03, depth=1.4))
    blobs = []
    for i in range(7):
        a = random.uniform(0, 6.28)
        r = random.uniform(0.3, 1.2) * spread
        s = random.uniform(0.8, 1.15) * spread
        blobs.append((math.cos(a) * r, math.sin(a) * r, h * 0.78 + random.uniform(-0.3, 0.9), s))
        p.append(prim('ico', 'leaf', m['leaf'] if i % 2 else m['leaf2'], loc=blobs[-1][:3], scale=(s, s, s * 0.8), subdivisions=2, radius=1))
    for o in p[5:]:
        for v in o.data.vertices:
            v.co += mathutils.Vector((random.uniform(-0.1, 0.1), random.uniform(-0.1, 0.1), random.uniform(-0.1, 0.1)))
    cards = []
    for i in range(40):
        bx, by, bz, s = random.choice(blobs)
        th, ph = random.uniform(0, 6.28), random.uniform(-0.3, 1.2)
        rr = s * random.uniform(0.85, 1.15)
        loc = (bx + math.cos(th) * math.cos(ph) * rr, by + math.sin(th) * math.cos(ph) * rr, bz + math.sin(ph) * rr * 0.8)
        cards.append(prim('plane', 'card', t['leafcard'], loc=loc, rot=(random.uniform(0.6, 1.6), 0, th + random.uniform(-0.5, 0.5)), size=random.uniform(1.0, 1.4)))
    return group(name, p + cards)


def burn_barrel(m, t):
    p = [prim('cyl', 'drum', t['rust'], loc=(0, 0, 0.45), vertices=16, radius=0.3, depth=0.9)]
    for z in (0.2, 0.7):
        p.append(prim('torus', 'rib', t['rust'], loc=(0, 0, z), major_radius=0.305, minor_radius=0.015, major_segments=16, minor_segments=4))
    p.append(prim('cyl', 'ash', t['ash'], loc=(0, 0, 0.82), vertices=16, radius=0.28, depth=0.02))
    for k in range(5):
        a = k * 1.256
        p.append(prim('cone', 'flame', t['fire'], loc=(math.cos(a) * 0.1, math.sin(a) * 0.1, 1.0), vertices=6, radius1=0.12, radius2=0.0, depth=0.4 + 0.1 * (k % 2)))
    p.append(prim('cone', 'flame', t['fire'], loc=(0, 0, 1.1), vertices=6, radius1=0.16, radius2=0.0, depth=0.6))
    return group('burn_barrel', p)


def dumpster(m, t):
    p = [prim('cube', 'body', t['dgreen'], loc=(0, 0, 0.7), scale=(0.95, 0.6, 0.55), bevel=0.03)]
    p.append(prim('cube', 'lid', t['blackp'], loc=(0, 0.05, 1.28), rot=(0.12, 0, 0), scale=(0.98, 0.64, 0.03)))
    p.append(prim('cube', 'rim', t['dgreen'], loc=(0, 0, 1.22), scale=(0.98, 0.63, 0.03)))
    for x in (-0.8, 0.8):
        for y in (-0.45, 0.45):
            p.append(prim('cyl', 'wheel', t['blackp'], loc=(x, y, 0.08), rot=(0, math.pi / 2, 0), vertices=10, radius=0.08, depth=0.06))
    for y in (-0.62, 0.62):
        p.append(prim('cube', 'bar', m['metal'], loc=(0, y, 0.9), scale=(0.85, 0.03, 0.03)))
    p.append(prim('cube', 'bag', t['blackp'], loc=(0.5, -0.75, 0.2), rot=(0, 0, 0.4), scale=(0.25, 0.2, 0.2), bevel=0.1))
    return group('dumpster', p)


def mattress(m, t):
    p = [prim('cube', 'mat', t['mattress'], loc=(0, 0, 0.09), rot=(0, 0, 0.05), scale=(0.95, 0.45, 0.09), bevel=0.05)]
    p.append(prim('cyl', 'stain', t['stain'], loc=(0.3, 0.1, 0.18), vertices=10, radius=0.22, depth=0.005))
    p.append(prim('cube', 'blanket', t['tarp2'], loc=(-0.25, 0, 0.2), rot=(0.05, 0.03, 0.2), scale=(0.55, 0.5, 0.03), bevel=0.02))
    p.append(prim('cube', 'pillow', t['cardboard'], loc=(0.75, 0, 0.22), scale=(0.15, 0.3, 0.05), bevel=0.03))
    return group('mattress', p)


def tent(m, t):
    # двускатная палатка из брезента
    bm_verts = [(-1.1, -0.9, 0), (1.1, -0.9, 0), (1.1, 0.9, 0), (-1.1, 0.9, 0), (-1.1, 0, 1.2), (1.1, 0, 1.2)]
    me = bpy.data.meshes.new('tent')
    me.from_pydata(bm_verts, [], [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4)])
    ob = bpy.data.objects.new('tentmesh', me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(t['tarp'])
    mod = ob.modifiers.new('so', 'SOLIDIFY')
    mod.thickness = 0.02
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier=mod.name)
    p = [ob]
    p.append(prim('cube', 'tarp', t['tarp2'], loc=(0.3, 0.2, 1.05), rot=(0.75, 0.1, 0.05), scale=(0.6, 0.6, 0.01)))
    for x in (-1.15, 1.15):
        p.append(prim('cyl', 'pole', m['metal'], loc=(x, 0, 0.6), vertices=6, radius=0.02, depth=1.25))
    p.append(prim('cube', 'flap', t['cardboard'], loc=(1.3, 0.3, 0.3), rot=(0, -0.3, 0.2), scale=(0.02, 0.35, 0.3)))
    return group('tent', p)


def cardboard_box(m, t):
    p = []
    rnd = random.Random(11)
    specs = [((0, 0, 0.2), (0.3, 0.25, 0.2), 0.1), ((0.55, 0.1, 0.15), (0.22, 0.2, 0.15), -0.3), ((0.15, 0.05, 0.55), (0.22, 0.18, 0.15), 0.4),
             ((-0.5, -0.1, 0.02), (0.4, 0.3, 0.02), 0.6)]
    for loc, sc, rz in specs:
        p.append(prim('cube', 'box', t['cardboard'], loc=loc, rot=(0, 0, rz), scale=sc, bevel=0.005))
    p.append(prim('cube', 'flapa', t['cardboard'], loc=(0, 0.27, 0.45), rot=(-0.6, 0, 0.1), scale=(0.29, 0.005, 0.12)))
    return group('cardboard_box', p)


def shopping_cart(m, t):
    p = []
    # корзина: каркас из рёбер
    for y in (-0.3, 0.3):
        for z in (0.45, 0.95):
            p.append(prim('cyl', 'rail', t['chrome'], loc=(0, y, z), rot=(0, math.pi / 2, 0), vertices=6, radius=0.012, depth=0.95))
    for x in (-0.47, 0.47):
        for z in (0.45, 0.95):
            p.append(prim('cyl', 'rail', t['chrome'], loc=(x, 0, z), rot=(math.pi / 2, 0, 0), vertices=6, radius=0.012, depth=0.6))
    for k in range(9):
        x = -0.45 + k * 0.1125
        for y in (-0.3, 0.3):
            p.append(prim('cyl', 'wire', t['chrome'], loc=(x, y, 0.7), vertices=4, radius=0.006, depth=0.5))
    for k in range(5):
        y = -0.3 + k * 0.15
        for x in (-0.47, 0.47):
            p.append(prim('cyl', 'wire', t['chrome'], loc=(x, y, 0.7), vertices=4, radius=0.006, depth=0.5))
    p.append(prim('cube', 'floor', t['chrome'], loc=(0, 0, 0.45), scale=(0.47, 0.3, 0.005)))
    p.append(prim('cyl', 'handle', t['redw'], loc=(0.62, 0, 1.02), rot=(math.pi / 2, 0, 0), vertices=8, radius=0.02, depth=0.62))
    for y in (-0.3, 0.3):
        p.append(prim('cyl', 'hb', t['chrome'], loc=(0.55, y, 0.98), rot=(0, 1.2, 0), vertices=6, radius=0.012, depth=0.18))
    for x in (-0.4, 0.4):
        for y in (-0.25, 0.25):
            p.append(prim('cyl', 'leg', t['chrome'], loc=(x, y, 0.24), vertices=6, radius=0.012, depth=0.42))
            p.append(prim('cyl', 'wheel', t['blackp'], loc=(x, y, 0.05), rot=(math.pi / 2, 0, 0), vertices=8, radius=0.05, depth=0.03))
    p.append(prim('cube', 'junk', m['ad'], loc=(0, 0, 0.6), scale=(0.3, 0.2, 0.12), bevel=0.04))
    p.append(prim('cube', 'bag', t['blackp'], loc=(-0.2, 0.05, 0.85), scale=(0.2, 0.18, 0.2), bevel=0.08))
    return group('shopping_cart', p)


def fence(m, t):
    """Секция сетчатого забора 3 м (вдоль X)."""
    p = []
    for x in (-1.5, 1.5):
        p.append(prim('cyl', 'post', t['chainlink'], loc=(x, 0, 1.0), vertices=8, radius=0.035, depth=2.0))
    p.append(prim('cyl', 'top', t['chainlink'], loc=(0, 0, 1.98), rot=(0, math.pi / 2, 0), vertices=6, radius=0.02, depth=3.0))
    # сетка — ромбы из тонких наклонных прутьев
    for k in range(-14, 15):
        x = k * 0.11
        for sgn in (-1, 1):
            p.append(prim('cyl', 'wire', t['chainlink'], loc=(x, 0, 1.0), rot=(0, sgn * 0.98, 0), vertices=3, radius=0.004, depth=2.3))
    ob = group('fence', p)
    # обрезать прутья за пределами рамки
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(1.5, 0, 0), plane_no=(1, 0, 0), clear_outer=True)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(-1.5, 0, 0), plane_no=(-1, 0, 0), clear_outer=True)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 2.0), plane_no=(0, 0, 1), clear_outer=True)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0.03), plane_no=(0, 0, -1), clear_outer=True)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def parking_meter(m, t):
    p = [prim('cyl', 'pole', m['metal'], loc=(0, 0, 0.55), vertices=8, radius=0.04, depth=1.1)]
    p.append(prim('cube', 'head', m['steel'], loc=(0, 0, 1.25), scale=(0.11, 0.09, 0.17), bevel=0.04))
    p.append(prim('cube', 'win', m['ad'], loc=(0, -0.09, 1.3), scale=(0.07, 0.01, 0.05)))
    p.append(prim('cube', 'slot', m['dark'], loc=(0, -0.09, 1.18), scale=(0.03, 0.01, 0.01)))
    return group('parking_meter', p)


def police_barrier(m, t):
    p = []
    for k in range(6):
        p.append(prim('cube', 'stripe', t['redw'] if k % 2 == 0 else m['white'], loc=(-1.0 + k * 0.4 + 0.2, 0, 0.95), scale=(0.2, 0.03, 0.1)))
    for x in (-0.9, 0.9):
        p.append(prim('cube', 'leg', m['white'], loc=(x, 0, 0.45), scale=(0.03, 0.03, 0.45)))
        p.append(prim('cube', 'foot', t['blackp'], loc=(x, 0, 0.03), scale=(0.05, 0.3, 0.03)))
    p.append(prim('cube', 'plate', t['police'], loc=(0, -0.035, 0.65), scale=(0.4, 0.005, 0.1)))
    return group('police_barrier', p)


def newspaper_box(m, t):
    p = [prim('cube', 'box', t['news'], loc=(0, 0, 0.7), scale=(0.25, 0.22, 0.35), bevel=0.02)]
    p.append(prim('cube', 'stand', m['metal'], loc=(0, 0, 0.18), scale=(0.2, 0.18, 0.18)))
    p.append(prim('cube', 'win', m['glass'], loc=(0, -0.225, 0.75), scale=(0.18, 0.005, 0.18)))
    return group('newspaper_box', p)


def phone_booth(m, t):
    p = [prim('cube', 'roof', t['blue'], loc=(0, 0, 2.3), scale=(0.55, 0.55, 0.08), bevel=0.02)]
    for x in (-0.5, 0.5):
        for y in (-0.5, 0.5):
            p.append(prim('cube', 'post', t['blue'], loc=(x, y, 1.15), scale=(0.04, 0.04, 1.15)))
    for (loc, sc) in (((0, 0.5, 1.2), (0.47, 0.01, 0.9)), ((-0.5, 0, 1.2), (0.01, 0.47, 0.9)), ((0.5, 0, 1.2), (0.01, 0.47, 0.9))):
        p.append(prim('cube', 'glass', t['glass2'], loc=loc, scale=sc))
    p.append(prim('cube', 'phone', m['dark'], loc=(0, 0.42, 1.35), scale=(0.15, 0.06, 0.22), bevel=0.02))
    p.append(prim('cube', 'sign', m['white'], loc=(0, -0.56, 2.2), scale=(0.4, 0.01, 0.06)))
    return group('phone_booth', p)


def billboard(m, t):
    p = []
    for x in (-1.5, 1.5):
        p.append(prim('cyl', 'post', m['metal'], loc=(x, 0.1, 2.5), vertices=10, radius=0.12, depth=5.0))
    p.append(prim('cube', 'frame', m['metal'], loc=(0, 0.05, 5.5), scale=(3.1, 0.12, 1.6), bevel=0.03))
    ad = prim('plane', 'ad', t['billboard'], loc=(0, -0.08, 5.5), rot=(math.pi / 2, 0, 0), scale=(3.0, 1.5, 1))
    p.append(ad)
    p.append(prim('cube', 'walk', m['metal'], loc=(0, -0.4, 3.85), scale=(3.0, 0.3, 0.02)))
    for k in range(3):
        p.append(prim('cyl', 'lamp', m['metal'], loc=(-2 + k * 2, -0.6, 7.25), rot=(1.2, 0, 0), vertices=6, radius=0.05, depth=0.6))
    return group('billboard', p)


def bus_bench(m, t):
    p = []
    for k in range(4):
        p.append(prim('cube', 'slat', m['steel'], loc=(0, -0.18 + k * 0.12, 0.45), scale=(1.0, 0.045, 0.02)))
    p.append(prim('cube', 'back', m['steel'], loc=(0, 0.28, 0.75), rot=(-0.12, 0, 0), scale=(1.0, 0.02, 0.22)))
    p.append(prim('cube', 'ad', m['ad'], loc=(0, 0.3, 0.75), rot=(-0.12, 0, 0), scale=(0.9, 0.005, 0.18)))
    for x in (-0.9, 0, 0.9):
        p.append(prim('cube', 'leg', m['metal'], loc=(x, 0, 0.22), scale=(0.03, 0.22, 0.22)))
    return group('bus_bench', p)


def atm(m, t):
    p = [prim('cube', 'body', m['steel'], loc=(0, 0, 0.85), scale=(0.35, 0.3, 0.85), bevel=0.03)]
    p.append(prim('plane', 'panel', t['atm'], loc=(0, -0.305, 1.25), rot=(math.pi / 2, 0, 0), scale=(0.3, 0.3, 1)))
    p.append(prim('cube', 'hood', m['dark'], loc=(0, -0.33, 1.62), scale=(0.34, 0.06, 0.04)))
    p.append(prim('cube', 'ledge', m['dark'], loc=(0, -0.38, 0.92), rot=(0.3, 0, 0), scale=(0.3, 0.1, 0.02)))
    return group('atm', p)


def bollard(m, t):
    p = [prim('cyl', 'b', m['metal'], loc=(0, 0, 0.45), vertices=12, radius=0.08, depth=0.9)]
    p.append(prim('sphere', 'top', m['metal'], loc=(0, 0, 0.9), segments=12, ring_count=6, radius=0.08))
    p.append(prim('cyl', 'band', m['yellow'], loc=(0, 0, 0.75), vertices=12, radius=0.082, depth=0.06))
    return group('bollard', p)


def mailbox(m, t):
    p = [prim('cube', 'box', t['mailblue'], loc=(0, 0, 0.85), scale=(0.25, 0.22, 0.3), bevel=0.02)]
    p.append(prim('cyl', 'top', t['mailblue'], loc=(0, 0, 1.15), rot=(math.pi / 2, 0, 0), vertices=16, radius=0.25, depth=0.44))
    p.append(prim('cube', 'slot', m['dark'], loc=(0, -0.225, 1.05), scale=(0.12, 0.01, 0.015)))
    for x in (-0.18, 0.18):
        p.append(prim('cube', 'leg', m['metal'], loc=(x, 0, 0.28), scale=(0.03, 0.15, 0.28)))
    return group('mailbox', p)


def traffic_sign(m, t, name, mat, octa):
    """Знак на столбе; лицевая сторона смотрит в -Y Blender (= +Z three.js)."""
    p = [prim('cyl', 'pole', m['metal'], loc=(0, 0, 1.25), vertices=8, radius=0.035, depth=2.5)]
    p.append(prim('plane', 'face', mat, loc=(0, -0.05, 2.3), rot=(math.pi / 2, 0, 0), size=0.64))
    if octa:
        p.append(prim('cyl', 'back', m['steel'], loc=(0, -0.035, 2.3), rot=(math.pi / 2, math.pi / 8, 0), vertices=8, radius=0.30, depth=0.02))
    else:
        p.append(prim('cube', 'back', m['steel'], loc=(0, -0.035, 2.3), scale=(0.32, 0.01, 0.32)))
    return group(name, p)


def awning(m, t):
    p = []
    for k in range(8):
        p.append(prim('cube', 'stripe', t['awning_r'] if k % 2 == 0 else t['awning_w'], loc=(-1.75 + k * 0.5, -0.5, 2.7), rot=(-0.45, 0, 0), scale=(0.25, 0.55, 0.015)))
        p.append(prim('cube', 'val', t['awning_r'] if k % 2 == 0 else t['awning_w'], loc=(-1.75 + k * 0.5, -1.0, 2.35), scale=(0.25, 0.01, 0.12)))
    for x in (-2.0, 2.0):
        p.append(prim('cyl', 'arm', m['metal'], loc=(x, -0.5, 2.7), rot=(-0.45 + math.pi / 2, 0, 0), vertices=6, radius=0.02, depth=1.15))
    return group('awning', p)


def vendor_stall(m, t):
    p = [prim('cube', 'counter', m['wood'], loc=(0, 0, 0.5), scale=(1.0, 0.45, 0.5), bevel=0.02)]
    p.append(prim('cube', 'top', m['white'], loc=(0, 0, 1.01), scale=(1.05, 0.5, 0.02)))
    for x in (-0.95, 0.95):
        for y in (-0.4, 0.4):
            p.append(prim('cyl', 'post', m['metal'], loc=(x, y, 1.6), vertices=6, radius=0.025, depth=1.2))
    for k in range(6):
        p.append(prim('cube', 'canopy', t['awning_r'] if k % 2 == 0 else t['awning_w'], loc=(-0.85 + k * 0.34, 0, 2.25), rot=(0.12, 0, 0), scale=(0.17, 0.6, 0.015)))
    for k in range(5):
        p.append(prim('sphere', 'fruit', m['orange'] if k % 2 else m['red'], loc=(-0.6 + k * 0.3, -0.1, 1.1), segments=8, ring_count=5, radius=0.09))
    p.append(prim('cube', 'crate', m['wood'], loc=(0.6, 0.1, 1.12), scale=(0.2, 0.15, 0.08)))
    return group('vendor_stall', p)


def police_sign(m, t):
    p = []
    for x in (-1.3, 1.3):
        p.append(prim('cyl', 'post', m['metal'], loc=(x, 0, 1.4), vertices=8, radius=0.05, depth=2.8))
    p.append(prim('cube', 'board', t['blue'], loc=(0, 0, 2.5), scale=(1.4, 0.06, 0.38), bevel=0.02))
    p.append(prim('plane', 'face', t['police'], loc=(0, -0.065, 2.5), rot=(math.pi / 2, 0, 0), scale=(1.32, 0.33, 1)))
    p.append(prim('cube', 'lightbar', m['tl_r'], loc=(-0.7, 0, 2.95), scale=(0.25, 0.08, 0.06)))
    p.append(prim('cube', 'lightbar2', t['blue'], loc=(0.7, 0, 2.95), scale=(0.25, 0.08, 0.06)))
    return group('police_station_sign', p)


def jail_bars(m, t):
    """Решётка камеры 2.4 x 2.6 м (вдоль X), с дверью в средней части."""
    p = [prim('cube', 'top', t['bars'], loc=(0, 0, 2.55), scale=(1.2, 0.05, 0.05)), prim('cube', 'bot', t['bars'], loc=(0, 0, 0.05), scale=(1.2, 0.05, 0.05)),
         prim('cube', 'mid', t['bars'], loc=(0, 0, 1.2), scale=(1.2, 0.04, 0.03))]
    for k in range(17):
        p.append(prim('cyl', 'bar', t['bars'], loc=(-1.15 + k * 0.14375, 0, 1.3), vertices=6, radius=0.018, depth=2.5))
    p.append(prim('cube', 'lock', m['dark'], loc=(0.35, -0.05, 1.1), scale=(0.06, 0.03, 0.08)))
    return group('jail_bars', p)


if __name__ == '__main__':
    reset()
    m = M()
    t = TM()
    objs = [streetlight(m), traffic_light(m), tree2(m, t, 'tree1', 1), tree2(m, t, 'tree2', 2, 6.5, 1.15), tree2(m, t, 'tree3', 5, 4.8, 0.85), palm(m), bench(m),
            trashbin(m), hydrant(m), busstop(m), ac_unit(m), watertank(m), fuelpump(m), barrier(m), cone(m), crate(m), planter(m),
            burn_barrel(m, t), dumpster(m, t), mattress(m, t), tent(m, t), cardboard_box(m, t), shopping_cart(m, t), fence(m, t),
            parking_meter(m, t), police_barrier(m, t), newspaper_box(m, t), phone_booth(m, t), billboard(m, t), bus_bench(m, t),
            atm(m, t), bollard(m, t), mailbox(m, t), traffic_sign(m, t, 'sign_stop', t['stop'], True),
            traffic_sign(m, t, 'sign_oneway', t['oneway'], False), awning(m, t), vendor_stall(m, t), police_sign(m, t), jail_bars(m, t)]
    for i, o in enumerate(objs):
        smooth(o, 35)
        o.location = (i * 6, 0, 0)  # разнести для удобства просмотра; в игре позиция задаётся заново
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    path = os.path.join(ROOT, 'city', 'props.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_image_format='WEBP', export_animations=False)
    print('exported', path, os.path.getsize(path))
    for o in objs:
        print('TRIS', o.name, sum(len(p.vertices) - 2 for p in o.data.polygons))
