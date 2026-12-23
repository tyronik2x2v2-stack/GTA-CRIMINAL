// Чтение анимаций GTA San Andreas (IFP, формат ANP3).
// → [{ name, bones: [{ name, id, frames: [{ t, q:[x,y,z,w], p:[x,y,z]|null }] }] }]
export function parseIfp(b) {
  if (b.toString('latin1', 0, 4) !== 'ANP3') throw new Error('Нужен IFP формата ANP3');
  const str = (o) => b.toString('latin1', o, o + 24).replace(/\0.*$/s, '');
  const out = [], n = b.readUInt32LE(32);
  let o = 36;
  for (let i = 0; i < n; i++) {
    const clip = { name: str(o).toLowerCase(), bones: [] }, k = b.readUInt32LE(o + 24);
    o += 36;
    for (let j = 0; j < k; j++) {
      const type = b.readUInt32LE(o + 24), cnt = b.readUInt32LE(o + 28), bone = { name: str(o), id: b.readInt32LE(o + 32), frames: [] };
      o += 36;
      if (type !== 3 && type !== 4) throw new Error(`Неизвестный тип кадров ${type} в ${clip.name}`);
      for (let f = 0; f < cnt; f++) {
        const s = (x) => b.readInt16LE(o + x * 2);
        bone.frames.push({ t: s(4) / 60, q: [s(0) / 4096, s(1) / 4096, s(2) / 4096, s(3) / 4096], p: type === 4 ? [s(5) / 1024, s(6) / 1024, s(7) / 1024] : null });
        o += type === 4 ? 16 : 10;
      }
      clip.bones.push(bone);
    }
    out.push(clip);
  }
  return out;
}
