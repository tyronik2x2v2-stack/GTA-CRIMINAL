// Документы игрока картинками, как в Arizona RP: паспорт, водительское удостоверение и лицензия на оружие
// рисуются на холсте и показываются в телефоне и в окне — вместо строки текста. Тот же рисунок видит и тот, кому
// вы показали документ (/pass, /lic): по сети уходят только поля, карточка рисуется уже у него.
import { G } from './state.js';
import { FACTIONS } from './factions.js';
import { sfx } from './audio.js';
import { chat } from './chat.js';
import { confirmBox } from './ui.js';


// ---------- данные документа ----------
export function docData(p = G.profile) {
  return {
    n: p.name || 'Игрок',
    a: p.age || 20,
    g: p.gender === 'f' ? 'Жен.' : 'Муж.',
    l: p.level || 1,
    id: G.playerId || 0,
    h: p.house != null ? 'дом №' + p.house : 'нет',
    f: p.faction ? FACTIONS[p.faction]?.name || p.faction : 'нет',
    c: !!p.licenses?.car,
    w: !!p.licenses?.gun,
    d: Date.now(),
    s: G.serverName || 'Vexorium',
  };
}

const serial = (id, kind) => {
  const a = String(1000 + (id * 7) % 9000), b = String(100000 + (id * 977) % 900000);
  return kind === 'pass' ? `${a} №${b}` : kind === 'lic' ? `ВУ ${a} ${b}` : `ЛО ${a}-${b}`;
};
const dateOf = (t, add = 0) => { const d = new Date(t + add); return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear(); };

// ---------- отрисовка ----------
// Карточка рисуется сразу под маленький размер: на телефоне в альбомной ориентации она занимает треть экрана,
// поэтому крупные буквы и короткие строки важнее, чем подробности. Раньше карточка была нарисована под монитор,
// а на экране телефона строки наезжали друг на друга.
const W = 560, H = 340;

function frame(g, kind) {
  const grad = g.createLinearGradient(0, 0, W, H);
  if (kind === 'pass') { grad.addColorStop(0, '#f6f1e4'); grad.addColorStop(1, '#e8dfca'); }
  else if (kind === 'lic') { grad.addColorStop(0, '#eff4f8'); grad.addColorStop(1, '#dde7f0'); }
  else { grad.addColorStop(0, '#f9eff1'); grad.addColorStop(1, '#f0e0e4'); }
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(120,110,90,0.10)'; g.lineWidth = 1; // защитная сетка
  for (let i = -H; i < W; i += 12) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); }
  g.strokeStyle = 'rgba(60,54,44,0.5)'; g.lineWidth = 2; g.strokeRect(6, 6, W - 12, H - 12);
  g.fillStyle = kind === 'pass' ? '#8d2b2b' : kind === 'lic' ? '#1f4e79' : '#6b1f2a';
  g.fillRect(6, 6, W - 12, 44);
  g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'left';
  g.font = 'bold 21px system-ui, sans-serif';
  g.fillText(kind === 'pass' ? 'ПАСПОРТ ГРАЖДАНИНА' : kind === 'lic' ? 'ВОДИТЕЛЬСКОЕ УДОСТОВЕРЕНИЕ' : 'ЛИЦЕНЗИЯ НА ОРУЖИЕ', 16, 28);
  g.font = 'bold 13px system-ui, sans-serif'; g.textAlign = 'right';
  g.fillText('VEXORIUM', W - 16, 28); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
}

function photo(g, d) {
  const x = 16, y = 64, w = 118, h = 132;
  g.fillStyle = '#cfc7b4'; g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(60,54,44,0.45)'; g.lineWidth = 2; g.strokeRect(x, y, w, h);
  g.fillStyle = '#9d9482';
  g.beginPath(); g.arc(x + w / 2, y + 48, 31, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(x + 12, y + h); g.quadraticCurveTo(x + w / 2, y + 72, x + w - 12, y + h); g.closePath(); g.fill();
  g.fillStyle = '#4a4438'; g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText('ФОТО', x + w / 2, y + h - 10);
  const hy = y + h + 8, hg = g.createLinearGradient(x, hy, x + w, hy + 22);
  hg.addColorStop(0, 'rgba(120,200,255,0.6)'); hg.addColorStop(0.5, 'rgba(255,255,255,0.8)'); hg.addColorStop(1, 'rgba(160,255,200,0.55)');
  g.fillStyle = hg; g.fillRect(x, hy, w, 22);
  g.fillStyle = 'rgba(40,40,60,0.8)'; g.font = 'bold 12px system-ui, sans-serif';
  g.fillText('VX·' + String(1000 + (d.id * 13) % 9000), x + w / 2, hy + 15); g.textAlign = 'left';
}

function fields(g, rows, x, y, step = 43) {
  for (const [k, v] of rows) {
    g.fillStyle = 'rgba(70,64,54,0.7)'; g.font = '12px system-ui, sans-serif';
    g.fillText(k, x, y);
    g.fillStyle = '#241f18'; g.font = 'bold 18px system-ui, sans-serif';
    g.fillText(String(v), x, y + 20);
    y += step;
  }
}

function stamp(g, text) {
  g.save();
  g.translate(W - 74, 176); g.rotate(-0.2);
  g.strokeStyle = 'rgba(150,30,30,0.5)'; g.lineWidth = 3;
  g.beginPath(); g.arc(0, 0, 42, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, 34, 0, Math.PI * 2); g.stroke();
  g.fillStyle = 'rgba(150,30,30,0.65)'; g.font = 'bold 13px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 0, -6); g.font = '10px system-ui, sans-serif'; g.fillText('VEXORIUM', 0, 10);
  g.restore(); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
}

function sign(g, name) {
  const x0 = 330, x1 = W - 16, y = H - 30;
  g.strokeStyle = '#26324a'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
  g.fillStyle = '#26324a'; g.font = 'italic 17px system-ui, sans-serif'; g.fillText(name, x0 + 4, y - 6);
  g.fillStyle = 'rgba(70,64,54,0.65)'; g.font = '10px system-ui, sans-serif'; g.fillText('Подпись владельца', x0, y + 13);
}

// → canvas с документом
export function docCanvas(kind, d = docData()) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  frame(g, kind);
  photo(g, d);
  const X = 150;
  if (kind === 'pass') {
    fields(g, [['Фамилия Имя', d.n.replace('_', ' ')], ['Дата рождения', `${dateOf(d.d - d.a * 365 * 864e5)}`], ['Возраст и пол', `${d.a} лет · ${d.g}`], ['Прописка', d.h], ['Организация', d.f]], X, 74, 43);
    g.fillStyle = '#241f18'; g.font = 'bold 16px system-ui, sans-serif';
    g.fillText(serial(d.id, 'pass'), X, H - 46);
    g.fillStyle = 'rgba(70,64,54,0.75)'; g.font = '11px system-ui, sans-serif';
    g.fillText(`Выдан: ${dateOf(d.d)}`, X, H - 26);
    stamp(g, 'ВЫДАН');
  } else if (kind === 'lic') {
    fields(g, [['Владелец', d.n.replace('_', ' ')], ['Категории', d.c ? 'B · легковые' : 'не открыта'], ['Номер', serial(d.id, 'lic')], ['Выдано', dateOf(d.d)], ['Действует до', dateOf(d.d, 5 * 365 * 864e5)]], X, 74, 43);
    stamp(g, d.c ? 'ЕСТЬ' : 'НЕТ');
  } else {
    fields(g, [['Владелец', d.n.replace('_', ' ')], ['Вид оружия', d.w ? 'травмат. и гладк.' : 'не выдано'], ['Номер', serial(d.id, 'gun')], ['Выдано', dateOf(d.d)], ['Действует до', dateOf(d.d, 365 * 864e5)]], X, 74, 43);
    stamp(g, d.w ? 'ЕСТЬ' : 'НЕТ');
  }
  sign(g, d.n.replace('_', ' '));
  return c;
}

export const docImage = (kind, d) => docCanvas(kind, d).toDataURL('image/png');

// ---------- окно документов ----------
let box = null;
export function openDocs(kind = 'pass', data = null, title = null) {
  const d = data || docData();
  closeDocs();
  const wrap = document.createElement('div');
  wrap.className = 'docs-wrap';
  const kinds = [['pass', 'Паспорт'], ['lic', 'Права'], ['gun', 'Лицензия']];
  wrap.innerHTML = `<div class="docs-case">
    <div class="docs-top"><span>${title || 'Документы'}</span><button class="docs-x">✕</button></div>
    <div class="docs-tabs">${kinds.map(([k, n]) => `<button class="docs-tab${k === kind ? ' on' : ''}" data-k="${k}">${n}</button>`).join('')}</div>
    <div class="docs-pic"></div>
    <div class="docs-foot"></div></div>`;
  const pic = wrap.querySelector('.docs-pic'), foot = wrap.querySelector('.docs-foot');
  const paint = (k) => {
    pic.innerHTML = '';
    const img = document.createElement('img');
    img.src = docImage(k, d);
    img.alt = 'Документ';
    pic.append(img);
    foot.textContent = k === 'pass' ? `ID ${d.id} · уровень ${d.l} · ${d.s}` : k === 'lic' ? (d.c ? 'Права категории B открыты' : 'Прав нет — их можно получить в автошколе') : (d.w ? 'Лицензия действительна' : 'Лицензии нет — её выдаёт мэрия');
    wrap.querySelectorAll('.docs-tab').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
  };
  paint(kind);
  wrap.querySelectorAll('.docs-tab').forEach((b) => (b.onclick = () => { sfx.click(); paint(b.dataset.k); }));
  wrap.querySelector('.docs-x').onclick = () => { sfx.click(); closeDocs(); };
  wrap.onclick = (e) => { if (e.target === wrap) closeDocs(); };
  document.body.append(wrap);
  box = wrap;
  sfx.open();
}

export function closeDocs() { if (box) { box.remove(); box = null; } }
export const docsOpen = () => !!box;

// ---------- показать документ другому игроку ----------
// по сети уходят только поля (короткая строка), карточка рисуется у того, кому показали
export const packDoc = (d) => 'DOC:' + JSON.stringify(d).slice(0, 380);
export function showPacked(text, who, kind = 'pass') {
  if (typeof text !== 'string' || !text.startsWith('DOC:')) return false;
  try {
    const d = JSON.parse(text.slice(4));
    if (!d || typeof d.n !== 'string') return false;
    openDocs(kind, d, `${who || d.n.replace('_', ' ')} показал документы`);
    return true;
  } catch { return false; }
}

// полицейский просит показать документы: игроку предлагается показать паспорт или лицензии
export function askShowDocs(who) {
  if (!G.gp) return;
  chat.info(`[${who}] просит показать документы`);
  confirmBox('Проверка документов', `${who} просит вас показать документы.`, 'Показать', 'Отказаться').then((ok) => {
    if (!ok) { chat.info('Вы отказались показать документы'); return; }
    G.gp.passportTo(who);
  });
}
