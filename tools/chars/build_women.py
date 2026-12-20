# Сборка женских вариантов (woman_skins.py -> woman_variant.mjs).
# Запуск: python3 tools/chars/build_women.py <woman_skins.json> <gt_dir с node_modules (gltf-transform, sharp)>
import json, os, shutil, subprocess, sys
res = json.load(open(sys.argv[1]))
GT = sys.argv[2]
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'www', 'assets', 'chars'))
shutil.copy(os.path.join(os.path.dirname(__file__), 'woman_variant.mjs'), os.path.join(GT, 'woman_variant.mjs'))
SCRATCH = os.path.dirname(os.path.abspath(sys.argv[1]))
for k, s in res.items():
    cfg = {'src': os.path.join(ROOT, 'woman.glb'), 'out': os.path.join(ROOT, k + '.glb'), 'diffuse': os.path.abspath(s['diffuse']),
           'keep': os.path.abspath(s['keep']), 'name': k, 'rough': 0.78, 'q': 84}
    cp = os.path.join(SCRATCH, f'cfg_{k}.json')
    json.dump(cfg, open(cp, 'w'))
    subprocess.run(['node', os.path.join(GT, 'woman_variant.mjs'), cp], check=True)
