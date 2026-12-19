// Сборка женского варианта из woman.glb: новая текстура Ch03_Body (webp), удаление наушников/очков (список keep),
// матовая ткань вместо глянца, очистка неиспользуемых данных (prune).
// Запуск: node woman_variant.mjs <cfg.json>   cfg: {src, out, diffuse, keep, name, rough}
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup } from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const doc = await io.read(cfg.src);
const root = doc.getRoot();
for (const n of root.listNodes()) for (const p of n.getMesh()?.listPrimitives() || []) {
  const mat = p.getMaterial();
  if (!mat || !/Ch03_Body/.test(mat.getName())) continue;
  if (cfg.keep) p.getIndices().setArray(new Uint32Array(JSON.parse(fs.readFileSync(cfg.keep, 'utf8'))));
  if (cfg.name) mat.setName('Ch03_Body_' + cfg.name);
  const buf = await sharp(cfg.diffuse).webp({ quality: cfg.q || 82 }).toBuffer();
  mat.getBaseColorTexture().setImage(new Uint8Array(buf)).setMimeType('image/webp');
  mat.setBaseColorFactor([1, 1, 1, 1]);
  if (cfg.rough != null) { mat.setMetallicRoughnessTexture(null); mat.setRoughnessFactor(cfg.rough); mat.setMetallicFactor(0); }
}
const bufs = root.listBuffers();
if (bufs.length > 1) { for (const a of root.listAccessors()) a.setBuffer(bufs[0]); for (const b of bufs.slice(1)) b.dispose(); }
await doc.transform(prune(), dedup());
await io.write(cfg.out, doc);
console.log('wrote', cfg.out, fs.statSync(cfg.out).size);
