// Документы игрока картинками, как в Arizona RP: паспорт, водительское удостоверение и лицензия на оружие
// рисуются на холсте и показываются в телефоне и в окне — вместо строки текста. Тот же рисунок видит и тот, кому
// вы показали документ (/pass, /lic): по сети уходят только поля, карточка рисуется уже у него.
import { G } from './state.js';
import { FACTIONS } from './factions.js';
import { sfx } from './audio.js';

const W = 720, H = 440;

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
function frame(g, kind) {
  const grad = g.createLinearGradient(0, 0, W, H);
  if (kind === 'pass') { grad.addColorStop(0, '#f4efe2'); grad.addColorStop(1, '#e6dcc6'); }
  else if (kind === 'lic') { grad.addColorStop(0, '#eef3f7'); grad.addColorStop(1, '#dbe6ef'); }
  else { grad.addColorStop(0, '#f7eef0'); grad.addColorStop(1, '#eedde1'); }
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // защитная сетка
  g.strokeStyle = 'rgba(120,110,90,0.10)'; g.lineWidth = 1;
  for (let i = -H; i < W; i += 14) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); }
  for (let i = 0; i < W + H; i += 22) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i - H, H); g.stroke(); }
  // рамка и полоса герба
  g.strokeStyle = 'rgba(60,54,44,0.55)'; g.lineWidth = 3; g.strokeRect(10, 10, W - 20, H - 20);
  g.fillStyle = kind === 'pass' ? '#8d2b2b' : kind === 'lic' ? '#1f4e79' : '#6b1f2a';
  g.fillRect(10, 10, W - 20, 54);
  g.fillStyle = '#fff'; g.font = 'bold 26px system-ui, sans-serif'; g.textBaseline = 'middle';
  g.fillText(kind === 'pass' ? 'ПАСПОРТ ГРАЖДАНИНА' : kind === 'lic' ? 'ВОДИТЕЛЬСКОЕ УДОСТОВЕРЕНИЕ' : 'ЛИЦЕНЗИЯ НА ОРУЖИЕ', 28, 39);
  g.font = 'bold 17px system-ui, sans-serif'; g.textAlign = 'right';
  g.fillText('VEXORIUM', W - 26, 39); g.textAlign = 'left';
}

function photo(g, d) {
  const x = 34, y = 92, w = 150, h = 186;
  g.fillStyle = '#cfc7b4'; g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(60,54,44,0.5)'; g.lineWidth = 2; g.strokeRect(x, y, w, h);
  // силуэт: голова и плечи
  g.fillStyle = '#9d9482';
  g.beginPath(); g.arc(x + w / 2, y + 66, 42, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(x + 18, y + h); g.quadraticCurveTo(x + w / 2, y + 96, x + w - 18, y + h); g.closePath(); g.fill();
  g.fillStyle = '#4a4438'; g.font = 'bold 15px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText('ФОТО', x + w / 2, y + h - 14); g.textAlign = 'left';
  // голограмма
  const hg = g.createLinearGradient(x, y + h + 12, x + w, y + h + 44);
  hg.addColorStop(0, 'rgba(120,200,255,0.55)'); hg.addColorStop(0.5, 'rgba(255,255,255,0.75)'); hg.addColorStop(1, 'rgba(160,255,200,0.5)');
  g.fillStyle = hg; g.fillRect(x, y + h + 12, w, 26);
  g.fillStyle = 'rgba(40,40,60,0.75)'; g.font = 'bold 13px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText('VX·' + String(1000 + (d.id * 13) % 9000), x + w / 2, y + h + 25); g.textAlign = 'left';
}

function fields(g, rows, x, y, step = 44) {
  for (const [k, v] of rows) {
    g.fillStyle = 'rgba(70,64,54,0.65)'; g.font = '15px system-ui, sans-serif'; g.textBaseline = 'alphabetic';
    g.fillText(k, x, y);
    g.fillStyle = '#241f18'; g.font = 'bold 22px system-ui, sans-serif';
    g.fillText(String(v), x, y + 26);
    y += step;
  }
}

function stamp(g, text) {
  g.save();
  g.translate(W - 120, H - 150); g.rotate(-0.22);
  g.strokeStyle = 'rgba(150,30,30,0.55)'; g.lineWidth = 4;
  g.beginPath(); g.arc(0, 0, 62, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 50, 0, Math.PI * 2); g.stroke();
  g.fillStyle = 'rgba(150,30,30,0.7)'; g.font = 'bold 17px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 0, -8); g.font = '13px system-ui, sans-serif'; g.fillText('VEXORIUM', 0, 16);
  g.restore(); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
}

function sign(g, name) {
  // подпись справа внизу, чтобы не наезжать на номер и дату выдачи
  const x0 = 430, x1 = W - 26, y = H - 52;
  g.strokeStyle = '#26324a'; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
  g.fillStyle = '#26324a'; g.font = 'italic 21px cursive, system-ui'; g.fillText(name, x0 + 6, y - 8);
  g.fillStyle = 'rgba(70,64,54,0.7)'; g.font = '13px system-ui, sans-serif'; g.fillText('Подпись владельца', x0, y + 18);
}

// → canvas с документом
export function docCanvas(kind, d = docData()) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  frame(g, kind);
  photo(g, d);
  const X = 214;
  if (kind === 'pass') {
    fields(g, [['Фамилия Имя', d.n.replace('_', ' ')], ['Дата рождения / возраст', `${dateOf(d.d - d.a * 365 * 864e5)} · ${d.a} лет`], ['Пол', d.g], ['Прописка', d.h], ['Организация', d.f]], X, 104, 46);
    g.fillStyle = '#241f18'; g.font = 'bold 20px system-ui, sans-serif';
    g.fillText(serial(d.id, 'pass'), X, H - 88);
    g.fillStyle = 'rgba(70,64,54,0.7)'; g.font = '14px system-ui, sans-serif';
    g.fillText(`Выдан: ${dateOf(d.d)} · ${d.s}`, X, H - 62);
    stamp(g, 'ВЫДАН');
  } else if (kind === 'lic') {
    fields(g, [['Владелец', d.n.replace('_', ' ')], ['Категории', d.c ? 'B · легковые автомобили' : 'не открыта'], ['Номер', serial(d.id, 'lic')], ['Выдано', dateOf(d.d)], ['Действительно до', dateOf(d.d, 5 * 365 * 864e5)]], X, 104, 46);
    stamp(g, d.c ? 'ДЕЙСТВУЕТ' : 'НЕТ');
  } else {
    fields(g, [['Владелец', d.n.replace('_', ' ')], ['Вид оружия', d.w ? 'травматическое и гладкоствольное' : 'не выдано'], ['Номер', serial(d.id, 'gun')], ['Выдано', dateOf(d.d)], ['Действительно до', dateOf(d.d, 365 * 864e5)]], X, 104, 46);
    stamp(g, d.w ? 'ДЕЙСТВУЕТ' : 'НЕТ');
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
export function showPacked(text, who) {
  if (typeof text !== 'string' || !text.startsWith('DOC:')) return false;
  try {
    const d = JSON.parse(text.slice(4));
    if (!d || typeof d.n !== 'string') return false;
    openDocs('pass', d, `Документ: ${who || d.n.replace('_', ' ')}`);
    return true;
  } catch { return false; }
}
