// Голос рядом: сервер получает кадры звука и раздаёт тем, кто стоит близко. IP игроков друг другу не видны, записи нигде не остаётся.
export const RANGE = [6, 22, 45], FRAME = 328; // шёпот, обычный голос, крик — метры
const SPARE = 65536; // сколько байт может ждать отправки: у кого связь не успевает, тот пропускает кадры
export function voiceFrame(p, buf, players, now = Date.now()) {
  if (!Buffer.isBuffer(buf) || buf.length !== FRAME || buf[0] !== 1 || !RANGE[buf[1]]) return 0;
  // 25 кадров в секунду и небольшой запас на рывки связи
  p.vox = Math.min(40, (p.vox ?? 40) + ((now - (p.voxAt || now)) / 1000) * 27); p.voxAt = now; if (p.vox < 1) return 0; p.vox--;
  if ((p.acc.mute || 0) > now || p.voxOff) return 0;
  const out = Buffer.from(buf), r = RANGE[buf[1]]; out.writeUInt16LE(p.id & 65535, 6); let n = 0;
  for (const q of players.values()) {
    if (q === p || q.voxOff || q.mp !== p.mp || (q.i || '') !== (p.i || '') || q.ws.readyState !== 1 || q.ws.bufferedAmount > SPARE) continue;
    if (Math.hypot(q.x - p.x, q.z - p.z) > r || Math.abs((q.y || 0) - (p.y || 0)) > 15) continue; q.ws.send(out, { binary: true }); n++;
  }
  return n;
}
