// Рабочий поток: читает текстуру карты и переводит её в формат видеокарты ПК, чтобы игра в это время не замирала (www/js/etc.js)
import { convert } from './etc.js';

self.onmessage = async (e) => {
  const { id, url, size, levels, alpha, how } = e.data;
  try {
    const r = await fetch(url);
    if (!r.ok) { self.postMessage({ id, status: r.status }); return; }
    const out = convert(new Uint8Array(await r.arrayBuffer()), size, levels, alpha, how);
    self.postMessage({ id, out }, [out.buffer]);
  } catch (x) { self.postMessage({ id, name: x?.name, message: String(x?.message || x) }); }
};
