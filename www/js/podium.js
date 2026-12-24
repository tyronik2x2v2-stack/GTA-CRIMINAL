// Окно с подиумом: слева разделы, посередине модель, справа карточки. Общее для доната, автосалона и тюнинга.
import { G, fmtMoney } from './state.js';
import { sfx } from './audio.js';
import { input } from './input.js';
import { Stage, picturesLive } from './showroom.js';

const $ = (id) => document.getElementById(id);
export const el = (cls, html = '', tag = 'div') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
export const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const svg = (d) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
export const cashLine = () => `<span class="vs-money">${fmtMoney(G.profile.cash)}<small>наличные</small></span><span class="vs-money bank">${fmtMoney(G.profile.bank)}<small>банк</small></span>`;
let open = null;

export class Podium {
  root = null; stage = null;
  // tabs: [ключ, название, контур]; top — то, что стоит в шапке между логотипом и крестиком
  frame(id, logo, tabs, top = '') {
    open?.close(); open = this; const r = this.root = el('vs', `<div class="vs-stage" data-stage></div><header><b class="vs-logo">${logo}</b>${top}<button class="vs-x" aria-label="Закрыть">${svg('M6 6l12 12M18 6 6 18')}</button></header><nav></nav><div class="vs-info"></div><aside></aside><section class="hidden"></section>`); r.id = id;
    const nav = r.querySelector('nav'); for (const [k, name, d] of tabs) { const b = el('', `${svg(d)}<span>${esc(name)}</span>`, 'button'); b.dataset.k = k; b.onclick = () => { sfx.click(); this.go(k); }; nav.append(b); }
    r.querySelector('.vs-x').onclick = () => { sfx.click(); this.close(); }; input.enabled = false; input.keys.clear(); input.release?.(); $('game').append(r); $('game').classList.add('staged');
    this.stage = new Stage(r); this.stage.setArea(r.querySelector('.vs-stage')); picturesLive(true); sfx.open();
    this.esc = (e) => { if (e.code === 'Escape' && $('dialog-layer').classList.contains('hidden')) { e.stopImmediatePropagation(); this.close(); } }; addEventListener('keydown', this.esc, true); return r;
  }
  close() {
    if (!this.root) return; if (open === this) open = null; this.seen?.disconnect(); this.seen = null; picturesLive(false); this.stage.dispose(); this.stage = null; this.root.remove(); this.root = null;
    $('game').classList.remove('staged'); input.enabled = true; input.keys.clear(); removeEventListener('keydown', this.esc, true); this.onClose?.();
  }
  tabOn(k) { this.root.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); }
  // картинка карточки снимается, только когда карточка показалась: в разделе бывает полсотни машин
  lazy(card, make) {
    this.seen ||= new IntersectionObserver((l) => { for (const e of l) if (e.isIntersecting) { this.seen?.unobserve(e.target); e.target._pic?.(); } }, { root: this.root.querySelector('aside'), rootMargin: '120px' });
    card._pic = () => { if (card.isConnected) make().then((u) => { if (u) card.querySelector('.im').style.backgroundImage = `url(${u})`; }); }; this.seen.observe(card);
  }
}
