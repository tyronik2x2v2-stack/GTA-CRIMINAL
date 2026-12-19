# Сборка GLB-вариантов персонажа из man.glb: текстуры (skins.py) + аксессуары (accessories.py) через variant.mjs
# Запуск: python3 tools/chars/build_chars.py <skins.json> <gt_dir с node_modules> [acc.glb]
import json, os, subprocess, sys
skins = json.load(open(sys.argv[1]))
GT = sys.argv[2]
ACC = sys.argv[3] if len(sys.argv) > 3 else None
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'www', 'assets', 'chars'))
PREFIX = {'bomzh': 'Bomzh', 'cop': 'Cop', 'gang_north': 'GangNorth', 'gang_south': 'GangSouth', 'medic': 'Medic',
          'fbi': 'Fbi', 'army': 'Army', 'mafia': 'Mafia', 'reporter': 'Reporter', 'gov': 'Gov', 'gang_east': 'GangEast',
          'fire': 'Fire', 'civ_hoodie': 'CivHoodie', 'civ_suit': 'CivSuit', 'civ_sport': 'CivSport', 'civ_worker': 'CivWorker',
          'civ_leather': 'CivLeather', 'civ_street': 'CivStreet', 'civ_track': 'CivTrack', 'civ_biz': 'CivBiz', 'civ_plaid': 'CivPlaid', 'civ_flannel': 'CivFlannel',
          'civ_bomber': 'CivBomber', 'civ_trackjkt': 'CivTrackJkt', 'civ_denim': 'CivDenim', 'civ_polo': 'CivPolo',
          'civ_summer': 'CivSummer', 'civ_dandy': 'CivDandy', 'civ_brownleather': 'CivBrownLeather'}
ATTACH = {'bomzh': {},  # капюшон и табличка на шее добавляются в игре (models.js)
          'cop': {'acc_police_cap': 'Head', 'lbl_police_back': 'Spine2', 'lbl_badge': 'Spine2'},
          'gang_north': {'acc_bandana': 'Head', 'lbl_north_back': 'Spine2'},
          'gang_south': {'acc_cap_back': 'Head', 'lbl_south_back': 'Spine2'},
          'medic': {'acc_short_hair': 'Head', 'lbl_medic_back': 'Spine2'},
          'fbi': {'acc_short_hair': 'Head', 'acc_sunglasses': 'Head', 'lbl_fbi_back': 'Spine2', 'lbl_fbi_chest': 'Spine2'},
          'army': {'acc_helmet_army': 'Head', 'lbl_army_back': 'Spine2'},
          'mafia': {'acc_short_hair': 'Head', 'acc_fedora': 'Head'},
          'reporter': {'acc_cap_press': 'Head', 'lbl_press_back': 'Spine2', 'lbl_press_chest': 'Spine2'},
          'gov': {'acc_short_hair': 'Head', 'lbl_gov_badge': 'Spine2'},
          'gang_east': {'acc_cap_east': 'Head', 'lbl_east_back': 'Spine2'},
          'fire': {'acc_fire_helmet': 'Head', 'lbl_fire_back': 'Spine2'},
          'civ_hoodie': {'acc_cap_grey': 'Head'},
          'civ_suit': {'acc_short_hair': 'Head'},
          'civ_sport': {'acc_short_hair': 'Head'},
          'civ_worker': {'acc_hardhat': 'Head'},
          'civ_leather': {'acc_short_hair': 'Head', 'acc_sunglasses': 'Head'},
          'civ_street': {'acc_cap_grey': 'Head'},
          'civ_track': {'acc_short_hair': 'Head'},
          'civ_biz': {'acc_short_hair': 'Head'},
          'civ_plaid': {'acc_cap_grey': 'Head'},
          'civ_flannel': {'acc_short_hair': 'Head'},
          'civ_bomber': {'acc_short_hair': 'Head'},
          'civ_trackjkt': {'acc_cap_grey': 'Head'},
          'civ_denim': {'acc_short_hair': 'Head'},
          'civ_polo': {'acc_short_hair': 'Head', 'acc_sunglasses': 'Head'},
          'civ_summer': {'acc_short_hair': 'Head'},
          'civ_dandy': {'acc_short_hair': 'Head'},
          'civ_brownleather': {'acc_short_hair': 'Head'}}
# лакированные туфли / ботинки: доп. параметры материала обуви
SHOES_EXTRA = {'mafia': {'rough': 0.25, 'noMR': True}, 'fbi': {'rough': 0.4, 'noMR': True}, 'civ_biz': {'rough': 0.3, 'noMR': True}, 'civ_dandy': {'rough': 0.3, 'noMR': True}}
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
               'Wolf3D_Outfit_Footwear': {'base': os.path.abspath(s['shoes']), 'rename': P + '_Shoes', **SHOES_EXTRA.get(k, {})},
               'Wolf3D_Skin': {'base': os.path.abspath(s['skin'])},
           }}
    if ACC:
        cfg['acc'] = {'file': ACC, 'attach': ATTACH[k]}
    cp = os.path.join(SCRATCH, f'cfg_{k}.json')
    json.dump(cfg, open(cp, 'w'))
    subprocess.run(['node', os.path.join(GT, 'variant.mjs'), cp], check=True)
