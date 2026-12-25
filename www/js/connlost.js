// Пропало соединение с сервером.
// Игрока выкидывает в лобби, а поверх открывается окно «У вас пропало соединение с сервером.
// Подключаемся к серверу…». Окно само переподключается и возвращает игрока в город, а если сервер
// долго не отвечает — честно об этом говорит и предлагает попробовать ещё раз.
export const LOST_KEY = 'vx_conn_lost';
export const LOST_TEXT = 'У вас пропало соединение с сервером. Подключаемся к серверу…';

// что нужно знать лобби, чтобы войти снова без ввода пароля
export function rememberLost(d) {
  try { sessionStorage.setItem(LOST_KEY, JSON.stringify({ ...d, at: Date.now() })); } catch {}
}
export function peekLost() {
  try {
    const r = JSON.parse(sessionStorage.getItem(LOST_KEY) || 'null');
    return r && Date.now() - (r.at || 0) < 15 * 60 * 1000 ? r : null;
  } catch { return null; }
}
export function forgetLost() { try { sessionStorage.removeItem(LOST_KEY); } catch {} }

// место, где игрока застала потеря связи: вернувшись в город, он окажется там же, а не на спавне
let backPos = null;
export const setBackPos = (p) => { backPos = p && Number.isFinite(p.x) && Number.isFinite(p.z) ? p : null; };
export const takeBackPos = () => { const r = backPos; backPos = null; return r; };

let root = null;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function build() {
  if (root) return root;
  root = el('div', 'conn-lost hidden');
  root.id = 'conn-lost';
  const card = el('div', 'cl-card');
  const dots = el('div', 'cl-dots');
  dots.append(el('i'), el('i'), el('i'));
  const wifi = el('div', 'cl-ico');
  wifi.innerHTML = '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2.5 8.5a16 16 0 0 1 19 0"/><path d="M5.5 12.2a11 11 0 0 1 13 0"/><path d="M8.7 15.9a6 6 0 0 1 6.6 0"/><circle cx="12" cy="19.4" r="1.2" fill="currentColor" stroke="none"/><path d="M3 3l18 18"/></svg>';
  card.append(wifi);
  const t = el('h2', '', 'Нет соединения'); t.id = 'cl-title';
  const p = el('p', '', LOST_TEXT); p.id = 'cl-text';
  const h = el('div', 'cl-hint', ''); h.id = 'cl-hint';
  const b = el('div', 'cl-btns'); b.id = 'cl-btns';
  card.append(t, p, dots, h, b);
  root.append(card);
  document.body.append(root);
  return root;
}

// Показать окно. buttons: [{ text, primary, fn }] — их может не быть, пока идёт подключение.
export function openLost({ title = 'Нет соединения', text = LOST_TEXT, hint = '', spin = true, buttons = null } = {}) {
  build();
  root.classList.remove('hidden');
  setLost({ title, text, hint, spin, buttons });
}
export function setLost({ title, text, hint, spin, buttons } = {}) {
  build();
  if (title != null) document.getElementById('cl-title').textContent = title;
  if (text != null) document.getElementById('cl-text').textContent = text;
  if (hint != null) document.getElementById('cl-hint').textContent = hint;
  if (spin != null) root.querySelector('.cl-dots').classList.toggle('hidden', !spin);
  const box = document.getElementById('cl-btns');
  if (buttons != null) {
    box.textContent = '';
    for (const b of buttons) {
      const btn = el('button', 'btn' + (b.primary ? ' primary' : '') + (b.ghost ? ' ghost' : ''), b.text);
      btn.onclick = () => { try { b.fn?.(); } catch (e) { console.warn(e); } };
      box.append(btn);
    }
    box.classList.toggle('hidden', !buttons.length);
  }
}
export function closeLost() { if (root) root.classList.add('hidden'); }
export const lostOpen = () => !!root && !root.classList.contains('hidden');
