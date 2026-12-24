// Цены машин для сервера: покупку проверяет он, а не игра. Запуск: node tools/car-prices.mjs → server/cars.json
import { readFileSync, writeFileSync } from 'node:fs';
const js = (f) => import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL('../www/js/' + f, import.meta.url))).toString('base64'));
export async function carPrices() {
  const { FLEET } = await js('fleet.js'), { OWN } = await js('owncars.js'), src = readFileSync(new URL('../www/js/models.js', import.meta.url), 'utf8'), out = {};
  const base = src.slice(src.indexOf('export const CAR_MODELS = {'), src.indexOf('export const CAR_COLORS'));
  for (const m of base.matchAll(/^ {2}(\w+): +\{.*?price: (\d+)/gm)) out[m[1]] = Number(m[2]);
  for (const [m, r] of Object.entries(FLEET)) if (!(m in out)) out[m] = ['trailer', 'train'].includes(r[2]) ? 0 : r[14];
  for (const [m, r] of Object.entries(OWN)) out[m] = r.price;
  return out;
}
if (process.argv[1]?.endsWith('car-prices.mjs')) { const p = await carPrices(); writeFileSync(new URL('../server/cars.json', import.meta.url), JSON.stringify(p) + '\n'); console.log(Object.keys(p).length, 'машин'); }
