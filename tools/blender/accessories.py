# Головные уборы/причёски для вариантов персонажа man.glb (бомж, полиция, банды, медик).
# Моделируются в мировых координатах позы покоя man.glb (подгоняются к мешу головы shrinkwrap-ом),
# затем variant.mjs перевешивает их на кость Head.
# Запуск: python3 tools/blender/accessories.py <man_dump.json> <out.glb> <tex_dir>
import bpy
import bmesh
import json
import math
import os
import sys
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
from common import reset, hexcol, smooth

DUMP, OUT, TEX = sys.argv[-3:]
os.makedirs(TEX, exist_ok=True)


def g2b(p):  # glTF (x,y,z) -> Blender (x,-z,y)
    return (p[0], -p[2], p[1])


def tex_material(name, img_path, rough=0.9, metal=0.0, color=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get('Principled BSDF')
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if img_path:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(img_path)
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    elif color:
        b.inputs['Base Color'].default_value = (*color, 1)
    return m


def flat(name, hexc, rough=0.6, metal=0.0):
    return tex_material(name, None, rough, metal, hexcol(hexc))


# ---------- текстуры ----------
def knit_tex(path, base, var=18, seed=0):
    rng = np.random.default_rng(seed)
    W, H = 256, 128
    x = np.arange(W)[None, :]
    y = np.arange(H)[:, None]
    rib = (np.sin(x / W * 2 * math.pi * 48) * 0.5 + 0.5) ** 0.6
    stitch = (np.sin(y / H * 2 * math.pi * 40 + (x % 8 < 4) * 1.5) * 0.5 + 0.5)
    k = 0.65 + 0.25 * rib + 0.1 * stitch + rng.normal(0, 0.04, (H, W))
    dirt = np.array(Image.fromarray((rng.random((H // 8, W // 8)) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC), np.float32) / 255
    k = k * (0.8 + 0.3 * dirt)
    c = np.array(base, np.float32)[None, None, :] * k[..., None]
    Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).save(path)


def bandana_tex(path, base, dot):
    W = 256
    im = Image.new('RGB', (W, W), base)
    dr = ImageDraw.Draw(im)
    rng = np.random.default_rng(4)
    for i in range(0, W, 32):
        for j in range(0, W, 32):
            ox, oy = i + (16 if (j // 32) % 2 else 0), j
            dr.ellipse((ox - 6, oy - 9, ox + 6, oy + 9), outline=dot, width=2)  # «огурец»
            dr.ellipse((ox - 2, oy - 2, ox + 2, oy + 2), fill=dot)
            dr.ellipse((ox + 10, oy + 12, ox + 13, oy + 15), fill=dot)
    for k in range(0, W, 64):
        dr.rectangle((0, k, W, k + 2), fill=dot)
    im.save(path)


def hair_tex(path):
    rng = np.random.default_rng(9)
    W = 256
    n = rng.random((W, W))
    n = np.array(Image.fromarray((n * 255).astype(np.uint8)).resize((W, W)).rotate(0), np.float32) / 255
    streak = np.array(Image.fromarray((rng.random((W, 16)) * 255).astype(np.uint8)).resize((W, W), Image.BICUBIC), np.float32) / 255
    k = 0.55 + 0.25 * n + 0.35 * streak
    c = np.array([38, 28, 22], np.float32)[None, None] * k[..., None]
    Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).save(path)


def cap_tex(path, base, seam):
    W = 256
    im = Image.new('RGB', (W, W), base)
    dr = ImageDraw.Draw(im)
    for k in range(6):
        x = int(k * W / 6)
        dr.line((x, 0, x, W), fill=seam, width=3)
    for yy in range(0, W, 6):
        dr.line((0, yy, W, yy), fill=tuple(max(0, c - 8) for c in base), width=1)
    im.save(path)


# ---------- голова-референс ----------
D = json.load(open(DUMP))


def head_ref():
    m = D['meshes']['Wolf3D_Skin']
    P = np.array(m['pos']).reshape(-1, 3)
    I = np.array(m['idx']).reshape(-1, 3)
    me = bpy.data.meshes.new('headref')
    me.from_pydata([g2b(p) for p in P], [], [tuple(int(x) for x in t) for t in I])
    ob = bpy.data.objects.new('headref', me)
    bpy.context.collection.objects.link(ob)
    return ob


def select_only(ob):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def apply_mods(ob):
    select_only(ob)
    for md in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=md.name)


def wrap(ob, ref, offset):
    md = ob.modifiers.new('sw', 'SHRINKWRAP')
    md.target = ref
    md.wrap_method = 'NEAREST_SURFACEPOINT'
    md.wrap_mode = 'OUTSIDE'
    md.offset = offset
    apply_mods(ob)


def cut_below(ob, front_z, back_z, keep_above=True, extra=0.0):
    """Срезать меш наклонной плоскостью (перед лица y=-0.1 -> front_z, затылок y=0.1 -> back_z)."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    co = Vector((0, -0.1, front_z + extra))
    d = Vector((0, 0.2, back_z - front_z)).normalized()
    no = Vector((0, -d.z, d.y))  # нормаль «вверх»
    if no.z < 0:
        no = -no
    if not keep_above:
        no = -no
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_inner=True)
    bm.to_mesh(ob.data)
    bm.free()


def solidify(ob, th, offset=1):
    md = ob.modifiers.new('so', 'SOLIDIFY')
    md.thickness = th
    md.offset = offset
    apply_mods(ob)


def sphere(name, loc, scale, seg=32, rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, location=loc)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = scale
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ob


def join(objs, name):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.active_object
    ob.name = name
    return ob


C = (0, -0.035, 1.745)  # центр черепа (Blender)


def beanie(ref):
    p = os.path.join(TEX, 'beanie.png')
    knit_tex(p, (58, 60, 50), seed=1)
    mat = tex_material('Beanie', p, rough=1.0)
    sh = sphere('beanie_shell', (0, -0.03, 1.755), (0.07, 0.075, 0.085))
    wrap(sh, ref, 0.012)
    # чуть «сползшая» макушка
    for v in sh.data.vertices:
        if v.co.z > 1.80:
            v.co.y += (v.co.z - 1.80) * 0.35
            v.co.z += (v.co.z - 1.80) * 0.15
    cut_below(sh, 1.775, 1.70)
    solidify(sh, 0.006)
    # отворот
    cuff = sphere('beanie_cuff', (0, -0.03, 1.755), (0.07, 0.075, 0.085))
    wrap(cuff, ref, 0.02)
    cut_below(cuff, 1.775, 1.70)
    cut_below(cuff, 1.775, 1.70, keep_above=False, extra=0.04)
    solidify(cuff, 0.008)
    ob = join([sh, cuff], 'acc_beanie')
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    smooth(ob, 60)
    return ob


def police_cap(ref):
    navy = flat('CapNavy', '#1c2539', 0.7)
    band = flat('CapBand', '#a51d1d', 0.6)
    visor = flat('CapVisor', '#0b0b0c', 0.2)
    gold = flat('CapBadge', '#d9b24a', 0.3, 0.9)
    # околыш
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=1, depth=0.05, location=(0, -0.03, 1.792))
    b = bpy.context.active_object
    b.scale = (0.088, 0.096, 1)
    bpy.ops.object.transform_apply(location=True, scale=True)
    wrap(b, ref, 0.01)
    b.data.materials.append(navy)
    # красный кант-лента
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=1, depth=0.022, location=(0, -0.03, 1.792))
    r = bpy.context.active_object
    r.scale = (0.092, 0.1, 1)
    bpy.ops.object.transform_apply(location=True, scale=True)
    wrap(r, ref, 0.013)
    r.data.materials.append(band)
    # тулья (верх, шире околыша, приподнята спереди)
    t = sphere('top', (0, -0.035, 1.838), (0.125, 0.13, 0.035))
    for v in t.data.vertices:
        v.co.z += max(0, -v.co.y - 0.035) * 0.35
    t.data.materials.append(navy)
    # козырёк
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1, depth=0.006, location=(0, 0, 0))
    v = bpy.context.active_object
    v.scale = (0.085, 0.06, 1)
    bpy.ops.object.transform_apply(location=True, scale=True)
    bm = bmesh.new()
    bm.from_mesh(v.data)
    bmesh.ops.delete(bm, geom=[q for q in bm.verts if q.co.y > -0.005], context='VERTS')
    bm.to_mesh(v.data)
    bm.free()
    v.rotation_euler = (math.radians(28), 0, 0)
    v.location = (0, -0.035 - 0.085, 1.773)
    bpy.ops.object.transform_apply(location=True, rotation=True)
    v.data.materials.append(visor)
    # кокарда
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.013, depth=0.006, location=(0, -0.143, 1.805), rotation=(math.pi / 2, 0, 0))
    k = bpy.context.active_object
    k.data.materials.append(gold)
    ob = join([b, r, t, v, k], 'acc_police_cap')
    smooth(ob, 40)
    return ob


def bandana(ref, base=(30, 110, 55), dot=(235, 235, 235), name='acc_bandana', matname='Bandana'):
    p = os.path.join(TEX, matname.lower() + '.png')
    bandana_tex(p, base, dot)
    mat = tex_material(matname, p, rough=0.85)
    sh = sphere('band_shell', (0, -0.03, 1.755), (0.07, 0.075, 0.085))
    wrap(sh, ref, 0.006)
    cut_below(sh, 1.79, 1.69)
    solidify(sh, 0.003)
    # узел и концы на затылке
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.022, location=(0, 0.07, 1.715))
    knot = bpy.context.active_object
    knot.scale = (1.2, 0.8, 0.9)
    parts = [sh, knot]
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(sx * 0.018, 0.085, 1.665))
        tail = bpy.context.active_object
        tail.scale = (0.03, 0.004, 0.09)
        tail.rotation_euler = (math.radians(-12), math.radians(sx * 14), 0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        parts.append(tail)
    ob = join(parts, name)
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    smooth(ob, 60)
    return ob


def cap_backwards(ref, base=(92, 44, 134), seam=(60, 24, 90), name='acc_cap_back'):
    p = os.path.join(TEX, 'cap.png')
    cap_tex(p, base, seam)
    mat = tex_material('CapFabric', p, rough=0.8)
    sh = sphere('cap_shell', (0, -0.03, 1.76), (0.07, 0.075, 0.085))
    wrap(sh, ref, 0.012)
    cut_below(sh, 1.78, 1.73)
    solidify(sh, 0.005)
    # козырёк назад (+Y в Blender = -Z в glTF = затылок)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1, depth=0.005, location=(0, 0, 0))
    v = bpy.context.active_object
    v.scale = (0.085, 0.075, 1)
    bpy.ops.object.transform_apply(location=True, scale=True)
    bm = bmesh.new()
    bm.from_mesh(v.data)
    bmesh.ops.delete(bm, geom=[q for q in bm.verts if q.co.y < 0.005], context='VERTS')
    bm.to_mesh(v.data)
    bm.free()
    v.rotation_euler = (math.radians(12), 0, 0)
    v.location = (0, -0.03 + 0.072, 1.765)
    bpy.ops.object.transform_apply(location=True, rotation=True)
    # кнопка
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=4, radius=0.008, location=(0, -0.02, 1.848))
    btn = bpy.context.active_object
    ob = join([sh, v, btn], name)
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    smooth(ob, 50)
    return ob


def short_hair(ref):
    p = os.path.join(TEX, 'hair.png')
    hair_tex(p)
    mat = tex_material('ShortHair', p, rough=0.75)
    sh = sphere('hair_shell', (0, -0.03, 1.755), (0.07, 0.075, 0.085), 40, 20)
    wrap(sh, ref, 0.007)
    cut_below(sh, 1.79, 1.66)
    solidify(sh, 0.004)
    sh.name = 'acc_short_hair'
    sh.data.materials.append(mat)
    smooth(sh, 60)
    return sh


FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def text_png(path, txt, col, w=512, h=96, stroke=(20, 20, 20)):
    from PIL import ImageFont
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    f = ImageFont.truetype(FONT, int(h * 0.72))
    bb = dr.textbbox((0, 0), txt, font=f, stroke_width=3)
    sc = min(1.0, (w - 8) / (bb[2] - bb[0]))
    if sc < 1:
        f = ImageFont.truetype(FONT, int(h * 0.72 * sc))
        bb = dr.textbbox((0, 0), txt, font=f, stroke_width=3)
    dr.text(((w - bb[2] - bb[0]) / 2, (h - bb[3] - bb[1]) / 2), txt, font=f, fill=col, stroke_width=3, stroke_fill=stroke)
    im.save(path)


def badge_png(path):
    im = Image.new('RGBA', (128, 160), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    dr.polygon([(64, 4), (122, 22), (116, 100), (64, 156), (12, 100), (6, 22)], fill=(196, 160, 60, 255))
    dr.polygon([(64, 18), (108, 32), (104, 96), (64, 140), (24, 96), (20, 32)], fill=(222, 190, 90, 255))
    pts = []
    for k in range(10):
        r = 34 if k % 2 == 0 else 14
        a = -math.pi / 2 + k * math.pi / 5
        pts.append((64 + r * math.cos(a), 74 + r * math.sin(a)))
    dr.polygon(pts, fill=(160, 120, 40, 255))
    im.save(path)


def clip_mat(name, path, rough=0.6, metal=0.0):
    m = tex_material(name, path, rough, metal)
    nt = m.node_tree
    t = [n for n in nt.nodes if n.type == 'TEX_IMAGE'][0]
    b = nt.nodes.get('Principled BSDF')
    mth = nt.nodes.new('ShaderNodeMath')
    mth.operation = 'GREATER_THAN'
    mth.inputs[1].default_value = 0.5
    nt.links.new(t.outputs['Alpha'], mth.inputs[0])
    nt.links.new(mth.outputs[0], b.inputs['Alpha'])
    return m


def label(name, mat, gpos, w, h, back=True, tilt=0.0):
    """Плоская надпись/шеврон. gpos — центр в координатах glTF; back=True — на спине (смотрит в -Z glTF)."""
    bpy.ops.mesh.primitive_plane_add(size=1, location=g2b(gpos), rotation=(math.pi / 2 + tilt, 0, math.pi if back else 0))
    ob = bpy.context.active_object
    ob.scale = (w, h, 1)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.name = name
    ob.data.materials.append(mat)
    return ob


def labels():
    out = []
    specs = [('lbl_police_back', 'ПОЛИЦИЯ', (235, 235, 235, 255), (0, 1.3, -0.131), 0.3, 0.06),
             ('lbl_north_back', 'NORTH SIDE', (240, 240, 240, 255), (0, 1.3, -0.131), 0.27, 0.055),
             ('lbl_south_back', 'SOUTH SIDE', (240, 208, 80, 255), (0, 1.3, -0.131), 0.27, 0.055),
             ('lbl_medic_back', 'СКОРАЯ ПОМОЩЬ', (200, 30, 30, 255), (0, 1.17, -0.108), 0.26, 0.04)]
    for name, txt, col, pos, w, h in specs:
        pth = os.path.join(TEX, name + '.png')
        text_png(pth, txt, col)
        tilt = -0.17 if pos[1] < 1.2 else 0.0
        out.append(label(name, clip_mat('Label_' + name[4:], pth), pos, w, h, True, tilt))
    pth = os.path.join(TEX, 'badge.png')
    badge_png(pth)
    out.append(label('lbl_badge', clip_mat('PoliceBadge', pth, 0.3, 0.8), (0.11, 1.36, 0.142), 0.045, 0.056, False))
    return out


# ---------- уборы для новых вариантов (ФБР, армия, мафия, СМИ, банда «Восточные», пожарный, рабочий) ----------
def noise_tex(path, base, var=14, seed=0, W=128):
    rng = np.random.default_rng(seed)
    n = np.array(Image.fromarray((rng.random((W // 8, W // 8)) * 255).astype(np.uint8)).resize((W, W), Image.BICUBIC), np.float32) / 255
    k = 0.85 + 0.25 * n + rng.normal(0, 0.03, (W, W))
    c = np.array(base, np.float32)[None, None] * k[..., None]
    Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).save(path)


def camo_tex(path, seed=3, W=256):
    rng = np.random.default_rng(seed)
    cols = [(92, 98, 60), (60, 70, 40), (112, 92, 60), (38, 36, 28)]
    im = np.zeros((W, W, 3), np.float32) + cols[0]
    for k, c in enumerate(cols[1:]):
        n = np.array(Image.fromarray((rng.random((W // 32, W // 32)) * 255).astype(np.uint8)).resize((W, W), Image.BICUBIC), np.float32) / 255
        im[n > 0.58 + k * 0.03] = c
    Image.fromarray(im.astype(np.uint8)).save(path)


def dome(ref, name, mat, offset, front, back, th, scale=(0.07, 0.075, 0.085)):
    sh = sphere(name + '_shell', (0, -0.03, 1.755), scale, 40, 20)
    wrap(sh, ref, offset)
    cut_below(sh, front, back)
    solidify(sh, th)
    sh.data.materials.append(mat)
    return sh


def disc(r_x, r_y, depth, z, y0=-0.03, verts=40, cut=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=1, depth=depth, location=(0, y0, z), end_fill_type='TRIFAN')
    v = bpy.context.active_object
    v.scale = (r_x, r_y, 1)
    bpy.ops.object.transform_apply(location=True, scale=True)
    if cut:
        bm = bmesh.new()
        bm.from_mesh(v.data)
        bmesh.ops.delete(bm, geom=[q for q in bm.verts if cut(q.co)], context='VERTS')
        bm.to_mesh(v.data)
        bm.free()
    return v


def tilt(ob, deg, y0, z0):
    """Наклонить объект вокруг оси X через точку (y0, z0): передний край (−Y) поднимается."""
    a = math.radians(deg)
    for v in ob.data.vertices:
        y, z = v.co.y - y0, v.co.z - z0
        v.co.y = y0 + y * math.cos(a) + z * math.sin(a)
        v.co.z = z0 - y * math.sin(a) + z * math.cos(a)


def cap_forward(ref, base, seam, name, matname):
    p = os.path.join(TEX, matname.lower() + '.png')
    cap_tex(p, base, seam)
    mat = tex_material(matname, p, rough=0.8)
    sh = sphere('cap_shell', (0, -0.03, 1.76), (0.07, 0.075, 0.085))
    wrap(sh, ref, 0.012)
    cut_below(sh, 1.775, 1.725)
    solidify(sh, 0.005)
    v = disc(0.085, 0.085, 0.008, 0, 0, 24, lambda c: c.y > 0.001)
    v.rotation_euler = (math.radians(14), 0, 0)  # козырёк вперёд и чуть вниз
    v.location = (0, -0.03 - 0.07, 1.768)
    bpy.ops.object.transform_apply(location=True, rotation=True)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=4, radius=0.008, location=(0, -0.025, 1.848))
    btn = bpy.context.active_object
    ob = join([sh, v, btn], name)
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    smooth(ob, 50)
    return ob


def sunglasses(ref):
    frame = flat('GlassesFrame', '#0c0c0d', 0.3, 0.2)
    lens = flat('GlassesLens', '#141a1e', 0.05, 0.6)
    parts = []
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=1, depth=0.003, location=(sx * 0.033, -0.127, 1.727), rotation=(math.pi / 2, 0, sx * math.radians(-8)))
        l = bpy.context.active_object
        l.scale = (0.024, 0.017, 1)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        l.data.materials.append(lens)
        parts.append(l)
        # дужка
        bpy.ops.mesh.primitive_cube_add(size=1, location=(sx * 0.081, -0.06, 1.733))
        t = bpy.context.active_object
        t.scale = (0.004, 0.115, 0.005)
        t.rotation_euler = (0, 0, sx * math.radians(-5))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        t.data.materials.append(frame)
        parts.append(t)
        # верхний ободок
        bpy.ops.mesh.primitive_cube_add(size=1, location=(sx * 0.035, -0.128, 1.743))
        b = bpy.context.active_object
        b.scale = (0.05, 0.005, 0.005)
        b.data.materials.append(frame)
        parts.append(b)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.131, 1.735))
    br = bpy.context.active_object
    br.scale = (0.022, 0.004, 0.004)
    br.data.materials.append(frame)
    parts.append(br)
    ob = join(parts, 'acc_sunglasses')
    return ob


def army_helmet(ref):
    p = os.path.join(TEX, 'helmet_camo.png')
    camo_tex(p, 7)
    mat = tex_material('HelmetArmy', p, rough=0.9)
    sh = dome(ref, 'helm', mat, 0.024, 1.775, 1.675, 0.008)
    rim = disc(0.1, 0.11, 0.008, 1.77, -0.03, 40)
    rim.rotation_euler = (math.radians(-8), 0, 0)
    bpy.ops.object.transform_apply(rotation=True)
    wrap(rim, ref, 0.03)
    rim.data.materials.append(mat)
    ob = join([sh, rim], 'acc_helmet_army')
    smooth(ob, 50)
    return ob


def fedora(ref):
    felt_p = os.path.join(TEX, 'fedora.png')
    noise_tex(felt_p, (34, 32, 34), seed=5)
    felt = tex_material('FedoraFelt', felt_p, rough=0.85)
    band = flat('FedoraBand', '#0a0a0a', 0.5)
    # тулья: цилиндр со скруглением, продольная вмятина сверху
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=1, depth=0.1, location=(0, -0.03, 1.835))
    cr = bpy.context.active_object
    cr.scale = (0.088, 0.1, 1)
    bpy.ops.object.transform_apply(location=True, scale=True)
    for v in cr.data.vertices:
        if v.co.z > 1.86:
            v.co.x *= 0.86
            v.co.y = (v.co.y + 0.03) * 0.9 - 0.03
            v.co.z -= 0.012 * math.exp(-(v.co.x / 0.03) ** 2)  # вмятина
            v.co.z -= max(0, -(v.co.y + 0.03)) * 0.12  # «щипок» спереди ниже
    bev = cr.modifiers.new('bv', 'BEVEL')
    bev.width = 0.012
    bev.segments = 3
    apply_mods(cr)
    cr.data.materials.append(felt)
    # лента
    bd = disc(0.09, 0.102, 0.022, 1.8)
    bd.data.materials.append(band)
    # поля: чуть загнуты вверх по бокам и вниз спереди
    br = disc(0.135, 0.15, 0.005, 1.787, -0.03, 48)
    for v in br.data.vertices:
        dx = abs(v.co.x) / 0.135
        dyf = max(0, -(v.co.y + 0.03)) / 0.15
        v.co.z += 0.022 * dx ** 3 - 0.012 * dyf ** 2
    br.data.materials.append(felt)
    ob = join([cr, bd, br], 'acc_fedora')
    smooth(ob, 40)
    return ob


def fire_helmet(ref):
    red = flat('FireHelmet', '#b0201a', 0.35)
    sh = dome(ref, 'fh', red, 0.03, 1.79, 1.7, 0.008)
    # поля: узкие спереди, широкие сзади
    br = disc(0.12, 0.13, 0.006, 1.744, -0.015, 48)
    for v in br.data.vertices:
        if v.co.y > 0:
            v.co.y += v.co.y * 0.35
            v.co.z -= v.co.y * 0.2
    tilt(br, 21, -0.015, 1.744)  # поля по линии среза купола (спереди выше)
    br.data.materials.append(red)
    ob = join([sh, br], 'acc_fire_helmet')
    smooth(ob, 40)
    return ob


def hardhat(ref):
    yel = flat('HardHat', '#e8b817', 0.4)
    sh = dome(ref, 'hh', yel, 0.026, 1.79, 1.72, 0.007)
    br = disc(0.1, 0.11, 0.005, 1.759, -0.03, 40)
    for v in br.data.vertices:
        if v.co.y < -0.03:
            v.co.y += (v.co.y + 0.03) * 0.45  # козырёк вперёд
    tilt(br, 17, -0.03, 1.759)
    br.data.materials.append(yel)
    ob = join([sh, br], 'acc_hardhat')
    smooth(ob, 40)
    return ob


def beret(ref):
    p = os.path.join(TEX, 'beret.png')
    noise_tex(p, (92, 30, 34), seed=8)
    mat = tex_material('Beret', p, rough=0.95)
    sh = sphere('beret', (0.02, -0.02, 1.8), (0.1, 0.1, 0.045), 32, 16)
    for v in sh.data.vertices:
        v.co.z -= max(0, v.co.x) * 0.25
    wrap_ = sh.modifiers.new('sw', 'SHRINKWRAP')
    wrap_.target = ref
    wrap_.wrap_mode = 'OUTSIDE'
    wrap_.offset = 0.006
    apply_mods(sh)
    sh.name = 'acc_beret'
    sh.data.materials.append(mat)
    smooth(sh, 60)
    return sh


def badge_round_png(path):
    im = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    dr.ellipse((4, 4, 124, 124), fill=(200, 170, 70, 255))
    dr.ellipse((16, 16, 112, 112), fill=(30, 60, 140, 255))
    dr.ellipse((30, 30, 98, 98), fill=(225, 200, 100, 255))
    pts = []
    for k in range(10):
        r = 26 if k % 2 == 0 else 11
        a = -math.pi / 2 + k * math.pi / 5
        pts.append((64 + r * math.cos(a), 64 + r * math.sin(a)))
    dr.polygon(pts, fill=(30, 60, 140, 255))
    im.save(path)


def top_ref():
    m = D['meshes']['Wolf3D_Outfit_Top']
    P = np.array(m['pos']).reshape(-1, 3)
    I = np.array(m['idx']).reshape(-1, 3)
    me = bpy.data.meshes.new('topref')
    me.from_pydata([g2b(p) for p in P], [], [tuple(int(x) for x in t) for t in I])
    ob = bpy.data.objects.new('topref', me)
    bpy.context.collection.objects.link(ob)
    return ob


def conform(ob, ref, offset=0.004, cuts=12):
    """Подразбить плоскую надпись и «натянуть» на поверхность одежды лучами вдоль нормали надписи,
    чтобы буквы не уходили внутрь изогнутой спины/груди."""
    select_only(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.subdivide(number_cuts=cuts)
    bpy.ops.object.mode_set(mode='OBJECT')
    nrm = ob.data.polygons[0].normal.copy()  # смотрит наружу от тела
    for v in ob.data.vertices:
        org = v.co + nrm * 0.3
        hit, loc, n, _ = ref.ray_cast(org, -nrm)
        if hit:
            v.co = loc + nrm * offset


def labels2():
    tref = top_ref()
    out = []
    Y = (240, 200, 40, 255)
    specs = [('lbl_fbi_back', 'ФБР', Y, (0, 1.3, -0.125), 0.24, 0.09, 256, 96),
             ('lbl_fbi_chest', 'ФБР', Y, (0.105, 1.37, 0.136), 0.06, 0.024, 256, 96),
             ('lbl_army_back', 'АРМИЯ', (225, 215, 170, 255), (0, 1.3, -0.125), 0.24, 0.06, 512, 120),
             ('lbl_press_back', 'ПРЕССА', (25, 25, 25, 255), (0, 1.3, -0.125), 0.26, 0.065, 512, 120),
             ('lbl_press_chest', 'ПРЕССА', (25, 25, 25, 255), (0.105, 1.37, 0.136), 0.07, 0.018, 512, 120),
             ('lbl_east_back', 'EAST SIDE', (25, 25, 25, 255), (0, 1.3, -0.125), 0.27, 0.055, 512, 96),
             ('lbl_fire_back', 'ПОЖАРНЫЙ', (235, 225, 90, 255), (0, 1.3, -0.125), 0.28, 0.055, 512, 96)]
    for name, txt, col, pos, w, h, pw, ph in specs:
        pth = os.path.join(TEX, name + '.png')
        stroke = (240, 240, 240) if col[0] < 60 else (20, 20, 20)
        text_png(pth, txt, col, pw, ph, stroke=stroke)
        ob = label(name, clip_mat('Label_' + name[4:], pth), pos, w, h, name.endswith('back'))
        conform(ob, tref)
        out.append(ob)
    pth = os.path.join(TEX, 'gov_badge.png')
    badge_round_png(pth)
    ob = label('lbl_gov_badge', clip_mat('GovBadge', pth, 0.3, 0.8), (0.11, 1.37, 0.136), 0.04, 0.04, False)
    conform(ob, tref, 0.004, 4)
    out.append(ob)
    bpy.data.objects.remove(tref)
    return out


if __name__ == '__main__':
    reset()
    ref = head_ref()
    objs = [beanie(ref), police_cap(ref), bandana(ref), cap_backwards(ref), short_hair(ref),
            bandana(ref, (110, 40, 150), (240, 210, 80), 'acc_bandana_purple', 'BandanaPurple')] + labels()
    objs += [sunglasses(ref), army_helmet(ref), fedora(ref), fire_helmet(ref), hardhat(ref), beret(ref),
             cap_forward(ref, (196, 178, 140), (150, 132, 98), 'acc_cap_press', 'CapPress'),
             cap_forward(ref, (232, 132, 24), (30, 30, 30), 'acc_cap_east', 'CapEast'),
             cap_forward(ref, (60, 60, 64), (36, 36, 40), 'acc_cap_grey', 'CapGrey')] + labels2()
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_image_format='WEBP', export_animations=False)
    print('exported', OUT, os.path.getsize(OUT))
