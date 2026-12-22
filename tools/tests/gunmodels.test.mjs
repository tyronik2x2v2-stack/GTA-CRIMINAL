import * as THREE from '../../www/lib/three.module.min.js';
import { GUN_MODELS } from '../../www/js/gunmodels.js';

const expected = ['pistol', 'rifle', 'smg', 'shotgun', 'taser'];
for (const name of expected) {
  const modelFactory = GUN_MODELS[name];
  if (typeof modelFactory !== 'function') throw new Error(`Missing model factory: ${name}`);

  const model = modelFactory();
  const meshes = [];
  model.traverse((node) => { if (node.isMesh) meshes.push(node); });
  if (!meshes.length) throw new Error(`Model has no meshes: ${name}`);

  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const values = [bounds.min.x, bounds.min.y, bounds.min.z, bounds.max.x, bounds.max.y, bounds.max.z,
    size.x, size.y, size.z];
  if (bounds.isEmpty() || !values.every(Number.isFinite) || values.some((v) => Math.abs(v) > 10)) {
    throw new Error(`Invalid geometry bounds: ${name} (${values.join(', ')})`);
  }
  if (size.x < 0.005 || size.y < 0.02 || size.z < 0.05) {
    throw new Error(`Unexpectedly small model dimensions: ${name} (${size.x}, ${size.y}, ${size.z})`);
  }

  for (const mesh of meshes) {
    const positions = mesh.geometry.getAttribute('position');
    if (!positions || positions.count < 3) throw new Error(`Missing vertex positions: ${name}`);
    for (const v of positions.array) if (!Number.isFinite(v)) throw new Error(`Non-finite vertex in ${name}`);
    mesh.geometry.dispose();
  }
  console.log(`OK: ${name} — ${meshes.length} mesh(es), bounds ${size.x.toFixed(3)} × ${size.y.toFixed(3)} × ${size.z.toFixed(3)} m`);
}
