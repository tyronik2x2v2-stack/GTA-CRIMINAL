# Сборка GLB-вариантов персонажа из man.glb: текстуры (skins.py) + аксессуары (accessories.py) через variant.mjs
# Запуск: python3 tools/chars/build_chars.py <skins.json> <gt_dir с node_modules> [acc.glb]
import json, os, subprocess, sys
skins = json.load(open(sys.argv[1]))
GT = sys.argv[2]
ACC = sys.argv[3] if len(sys.argv) > 3 else None
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'www', 'assets', 'chars'))
PREFIX = {'bomzh': 'Bomzh', 'cop': 'Cop', 'gang_north': 'GangNorth', 'gang_south': 'GangSouth', 'medic': 'Medic'}
ATTACH = {'bomzh': {'acc_beanie': 'Head'},
          'cop': {'acc_police_cap': 'Head', 'lbl_police_back': 'Spine2', 'lbl_badge': 'Spine2'},
          'gang_north': {'acc_bandana': 'Head', 'lbl_north_back': 'Spine2'},
          'gang_south': {'acc_cap_back': 'Head', 'lbl_south_back': 'Spine2'},
          'medic': {'acc_short_hair': 'Head', 'lbl_medic_back': 'Spine2'}}
import shutil
shutil.copy(os.path.join(os.path.dirname(__file__), 'variant.mjs'), os.path.join(GT, 'variant.mjs'))  # ESM ищет модули рядом со скриптом
SCRATCH = os.path.dirname(os.path.abspath(sys.argv[1]))
for k, s in skins.items():
    P = PREFIX[k]
    cfg = {'src': os.path.join(ROOT, 'man.glb'), 'out': os.path.join(ROOT, k + '.glb'), 'hair': False, 'beard': False,
           'indices': {'Wolf3D_Outfit_Top': os.path.abspath(s['keep'])},
           'materials': {
               'Wolf3D_Outfit_Top': {'base': os.path.abspath(s['top']), 'rename': P + '_Top', 'normalScale': 0.6, 'q': 80},
               'Wolf3D_Outfit_Bottom': {'base': os.path.abspath(s['bottom']), 'rename': P + '_Bottom', 'normalScale': 0.6, 'q': 80},
               'Wolf3D_Outfit_Footwear': {'base': os.path.abspath(s['shoes']), 'rename': P + '_Shoes'},
               'Wolf3D_Skin': {'base': os.path.abspath(s['skin'])},
           }}
    if ACC:
        cfg['acc'] = {'file': ACC, 'attach': ATTACH[k]}
    cp = os.path.join(SCRATCH, f'cfg_{k}.json')
    json.dump(cfg, open(cp, 'w'))
    subprocess.run(['node', os.path.join(GT, 'variant.mjs'), cp], check=True)
