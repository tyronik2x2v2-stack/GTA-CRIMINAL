// Меню паузы: продолжить, телефон, карта, задания дня, настройки, помощь, выход в лобби, выход из игры.
import { G, fmtMoney } from './state.js';
import { $, confirmBox, openBigMap } from './ui.js';
import { input } from './input.js';
import { sfx, engineSound, ambience } from './audio.js';
import { runCommand } from './chat.js';
import { openDaily } from './daily.js';
import { FACTIONS } from './factions.js';
import { openLayoutEditor } from './layout.js';

let api = null;
let openedAt = 0;

export function initPause(opts) {
  api = opts; // { gp, phone, net, settings: () => void }
  $('pause').addEventListener('click', (e) => { if (e.target.id === 'pause') closePause(); });
  $('pause').querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => { sfx.click(); act(b.dataset.p); }));
  $('saved-back').onclick = () => location.reload();
}

export const pauseOpen = () => !$('pause').classList.contains('hidden');

export function togglePause() { pauseOpen() ? closePause() : openPause(); }

export function openPause() {
  if (pauseOpen()) return;
  if (api.phone.isOpen) api.phone.close();
  const p = G.profile;
  $('pause-name').textContent = p.name.replace('_', ' ');
  const f = p.faction && FACTIONS[p.faction];
  $('pause-sub').textContent = f ? `${f.name} · ранг ${p.frank}` : 'Без организации';
  const h = Math.floor(p.playedMin / 60), m = Math.floor(p.playedMin % 60);
  const stats = [['Уровень', p.level], ['Наличные', fmtMoney(p.cash)], ['Банк', fmtMoney(p.bank || 0)], ['В игре', `${h} ч ${m} мин`], ['Сервер', G.serverName.replace(/^Vexorium · /, '')], ['ID', G.playerId ?? '—']];
  $('pause-stats').innerHTML = stats.map(() => '<div><b></b><span></span></div>').join('');
  $('pause-stats').querySelectorAll('div').forEach((d, i) => { d.querySelector('b').textContent = stats[i][1]; d.querySelector('span').textContent = stats[i][0]; });
  $('pause').classList.remove('hidden');
  openedAt = performance.now();
  input.enabled = false;
  input.keys?.clear?.();
  sfx.open();
}

export function closePause() {
  if (!pauseOpen()) return;
  $('pause').classList.add('hidden');
  input.enabled = true;
}

async function act(a) {
  switch (a) {
    case 'resume':
      closePause();
      if (window.vxPC) {
        try { $('touch-area')?.requestPointerLock?.(); } catch {}
      }
      break;
    case 'phone': closePause(); api.phone.open(); break;
    case 'map': closePause(); openBigMap(); break;
    case 'daily': closePause(); openDaily(); break;
    case 'settings': closePause(); api.settings(); break;
    case 'layout': closePause(); openLayoutEditor(); break;
    case 'help': closePause(); runCommand('/help'); break;
    case 'lobby': {
      closePause();
      if (!(await confirmBox('Выйти в лобби', 'Вернуться в главное меню? Прогресс сохранится.', 'Выйти', 'Отмена'))) return;
      await saveAndLeave();
      location.reload();
      break;
    }
    case 'quit': {
      closePause();
      if (!(await confirmBox('Выйти из игры', 'Сохранить прогресс и закрыть игру?', 'Выйти', 'Отмена'))) return;
      await saveAndLeave();
      const App = window.Capacitor?.Plugins?.App;
      if (App?.exitApp) { App.exitApp(); return; }
      try { window.close(); } catch {}
      $('saved-screen').classList.remove('hidden');
      break;
    }
  }
}

async function saveAndLeave() {
  api.gp.save();
  engineSound(false);
  ambience(false);
  // даём серверу получить сохранение до закрытия соединения
  await new Promise((r) => setTimeout(r, api.net ? 600 : 50));
  api.net?.close();
}

// Escape: закрыть меню паузы (не в тот же момент, когда оно открылось этой же клавишей)
export function pauseEscape() { if (pauseOpen() && performance.now() - openedAt > 150) closePause(); }
