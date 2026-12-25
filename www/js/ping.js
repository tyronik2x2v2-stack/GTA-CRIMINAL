// Пинг — время одного обмена с сервером по уже открытому соединению.
// Самый первый запрос ещё ищет адрес, соединяется и договаривается о шифровании: это несколько обменов подряд, поэтому за пинг его принимать нельзя.
let seq = 0;
export const httpOf = (url) => url.replace(/^ws/, 'http').replace(/\/wsru\/?$/, '').replace(/\/ws\/?$/, '');
// адрес /status именно этого мира: /wsru — «Русская зима» на том же хосте
export const statusOf = (url) => httpOf(url) + (/\/wsru\/?(?:\?|$)/.test(url) ? '/statusru' : '/status');
export async function pingOnce(http, wait = 4000) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), wait), t0 = performance.now();
  try {
    const u = `${http}?p=${++seq}`, r = await fetch(u, { signal: ctl.signal, cache: 'no-store' }), t = performance.now() - t0;
    await r.text(); if (!r.ok) throw new Error('status ' + r.status); // тело дочитать обязательно: иначе следующий запрос откроет новое соединение
    // браузер знает время самой сети: пока телефон занят загрузкой, код замечает ответ позже, чем он пришёл
    const e = performance.getEntriesByName(r.url || u).at(-1); return e?.requestStart > 0 && e.responseStart > e.requestStart ? e.responseStart - e.requestStart : t;
  } finally { clearTimeout(timer); }
}
// середина последних замеров: один случайный скачок число не портит
export const middle = (l) => { const s = [...l].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
export const addPing = (s, ms) => { s.pings = [...(s.pings || []), ms].slice(-5); s.ping = Math.max(1, Math.round(middle(s.pings))); };
