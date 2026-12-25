// Бизнесы для сервера: точки карты, которые можно купить. Запуск: node tools/places.mjs → server/places.json
import { writeFileSync } from 'node:fs';
export async function places() { const { PLACES } = await import('../www/js/gtasa-places.js'), n = {}; return PLACES.pois.filter((p) => ['shop', 'gas', 'gunshop', 'tuning', 'dealer', 'food', 'bar', 'clothes', 'service', 'rental', 'casino', 'market', 'warehouse'].includes(p.type)).map((p) => ({ id: `${p.type}${(n[p.type] = (n[p.type] || 0) + 1)}`, t: p.type, name: p.name, x: Math.round(p.x), z: Math.round(p.z) })); }
if (process.argv[1]?.endsWith('places.mjs')) { const p = await places(); writeFileSync(new URL('../server/places.json', import.meta.url), JSON.stringify(p) + '\n'); console.log(p.length, 'точек'); process.exit(0); }
