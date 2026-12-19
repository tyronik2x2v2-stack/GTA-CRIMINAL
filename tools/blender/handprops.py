# Ручные пропсы: табличка бомжа, дубинка, телефон, бутылка -> www/assets/city/handprops.glb
# У каждого объекта начало координат = точка хвата (центр кулака).
# Оси (в three.js после экспорта): +Y — «вверх» вдоль предмета (от кулака к концу), +Z — лицевая сторона.
import bpy
import math
import os
import sys
import tempfile
sys.path.insert(0, os.path.dirname(__file__))
from common import reset, material, hexcol, prim, join, smooth, ROOT
import proptex
from props import tex_mat

TEX = tempfile.mkdtemp(prefix='handtex_')


def group(name, parts):
    ob = join(parts, name)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def sign():
    proptex.sign_tex(os.path.join(TEX, 'sign.png'))
    face = tex_mat('SignCardboard', os.path.join(TEX, 'sign.png'), 0.95)
    edge = material('CardboardEdge', hexcol('#8a6a44'), rough=1.0)
    # картон 0.5 x 0.35, нижний край на 0.06 выше кулака; лицо в -Y Blender (= +Z three.js)
    p = [prim('cube', 'board', edge, loc=(0, 0, 0.06 + 0.175), scale=(0.25, 0.004, 0.175))]
    p.append(prim('plane', 'face', face, loc=(0, -0.0045, 0.235), rot=(math.pi / 2, 0, 0), scale=(0.25, 0.175, 1)))
    p.append(prim('plane', 'backface', edge, loc=(0, 0.0045, 0.235), rot=(-math.pi / 2, 0, 0), scale=(0.25, 0.175, 1)))
    # загнутый угол — для живости
    return group('sign', p)


def baton():
    blk = material('BatonRubber', hexcol('#141416'), rough=0.6)
    p = [prim('cyl', 'shaft', blk, loc=(0, 0, 0.2), vertices=10, radius=0.016, depth=0.55)]
    p.append(prim('cyl', 'grip', material('BatonGrip', hexcol('#222226'), rough=0.9), loc=(0, 0, -0.02), vertices=10, radius=0.019, depth=0.14))
    p.append(prim('cyl', 'side', blk, loc=(0, -0.07, 0.04), rot=(math.pi / 2, 0, 0), vertices=8, radius=0.014, depth=0.12))
    p.append(prim('sphere', 'tip', blk, loc=(0, 0, 0.475), segments=10, ring_count=5, radius=0.016))
    return group('baton', p)


def phone():
    body = material('PhoneBody', hexcol('#1b1c1f'), metal=0.5, rough=0.3)
    scr = material('PhoneScreen', hexcol('#203048'), rough=0.1, emit=hexcol('#5aa0ff'), emit_strength=1.5)
    p = [prim('cube', 'body', body, loc=(0, 0, 0.03), scale=(0.036, 0.0045, 0.075), bevel=0.004)]
    p.append(prim('cube', 'screen', scr, loc=(0, -0.0047, 0.032), scale=(0.032, 0.0005, 0.068)))
    p.append(prim('cyl', 'cam', material('PhoneCam', hexcol('#050505'), rough=0.1), loc=(0.02, 0.005, 0.09), rot=(math.pi / 2, 0, 0), vertices=10, radius=0.006, depth=0.002))
    return group('phone', p)


def bottle():
    glass = material('BottleGlass', hexcol('#2f5a2a'), rough=0.08, metal=0.1)
    lab = material('BottleLabel', hexcol('#d8c9a0'), rough=0.8)
    p = [prim('cyl', 'body', glass, loc=(0, 0, 0.04), vertices=14, radius=0.035, depth=0.2)]
    p.append(prim('cone', 'shoulder', glass, loc=(0, 0, 0.17), vertices=14, radius1=0.035, radius2=0.014, depth=0.06))
    p.append(prim('cyl', 'neck', glass, loc=(0, 0, 0.23), vertices=10, radius=0.013, depth=0.07))
    p.append(prim('cyl', 'label', lab, loc=(0, 0, 0.04), vertices=14, radius=0.0355, depth=0.08))
    p.append(prim('cyl', 'cap', material('BottleCap', hexcol('#b8a040'), metal=0.8, rough=0.4), loc=(0, 0, 0.27), vertices=10, radius=0.014, depth=0.012))
    return group('bottle', p)


if __name__ == '__main__':
    reset()
    objs = [sign(), baton(), phone(), bottle()]
    for i, o in enumerate(objs):
        smooth(o, 35)
        o.location = (i * 0.7, 0, 0)  # разнесены только для просмотра
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    path = os.path.join(ROOT, 'city', 'handprops.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_image_format='WEBP', export_animations=False)
    print('exported', path, os.path.getsize(path))
