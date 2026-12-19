// Окно настроек (используется в лаунчере и в игре).
import { saveSettings, DEFAULT_SETTINGS, resetAll } from './storage.js';
import { $, toast } from './ui.js';
import { sfx, setVolume } from './audio.js';
import { input, isPC, applyControlMode, lockInput, unlockInput } from './input.js';

// Список полей настроек. getFields() зависит от устройства: на ПК показываем
// настройки клавиатуры и мыши, на телефоне — джойстика и вибрации.
function getFields() {
  return [
  ['g', 'Графика'],
  ['graphics', 'Качество графики', 'select', [['low', 'Низкое (слабые ПК/телефоны)'], ['medium', 'Среднее'], ['high', 'Высокое']]],
  ['drawDistance', 'Дальность прорисовки', 'range', [120, 500, 10], (v) => v + ' м'],
  ['shadows', 'Тени', 'switch'],
  ['showFps', 'Показывать FPS', 'switch'],
  ['g', 'Звук'],
  ['volume', 'Громкость', 'range', [0, 1, 0.05], (v) => Math.round(v * 100) + '%'],
  ['g', 'Управление'],
  ['controlsMode', 'Режим управления', 'select', [['auto', 'Авто (по устройству)'], ['pc', 'Клавиатура и мышь (ПК)'], ['touch', 'Сенсор (телефон)']]],
  ['sensitivity', 'Чувствительность камеры', 'range', [0.3, 2.5, 0.1], (v) => (+v).toFixed(1)],
  ...(isPC() ? [
    ['mouseLock', 'Захват мыши (обзор от движения)', 'switch'],
    ['invertY', 'Инвертировать ось Y', 'switch'],
    ['pcHints', 'Панель подсказок управления', 'switch'],
  ] : [
    ['joystickSize', 'Размер джойстика', 'range', [0.7, 1.5, 0.05], (v) => Math.round(v * 100) + '%'],
    ['buttonsOpacity', 'Прозрачность кнопок', 'range', [0.3, 1, 0.05], (v) => Math.round(v * 100) + '%'],
    ['vibration', 'Вибрация', 'switch'],
  ]),
  ['g', 'Интерфейс'],
  ['chatLines', 'Строк чата', 'range', [3, 15, 1], (v) => v],
  ['chatSize', 'Размер шрифта чата', 'range', [0.8, 1.4, 0.05], (v) => Math.round(v * 100) + '%'],
  ['nametags', 'Ники над головами', 'switch'],
  ['g', 'Сеть'],
  ['serverUrl', 'Адрес своего сервера (ws://...)', 'text'],
  ];
}

export function openSettings(settings, onChange, opts = {}) {
  const body = $('settings-body');
  body.innerHTML = '';
  lockInput();
  const needRestart = ['graphics'];
  let closed = false;
  const onEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
  const onClose = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onEsc, true);
    $('settings').classList.add('hidden');
    unlockInput();
    opts.onClose?.();
  };
  for (const f of getFields()) {
    if (f[0] === 'g') {
      const g = document.createElement('div');
      g.className = 'set-group';
      g.textContent = f[1];
      body.appendChild(g);
      continue;
    }
    const [key, label, type, arg, fmt] = f;
    const row = document.createElement('div');
    row.className = 'set-row';
    const l = document.createElement('span');
    l.textContent = label;
    row.appendChild(l);
    let el;
    if (type === 'select') {
      el = document.createElement('select');
      for (const [v, t] of arg) { const o = document.createElement('option'); o.value = v; o.textContent = t; el.appendChild(o); }
      el.value = settings[key];
      el.onchange = () => {
        settings[key] = el.value;
        if (el.value === 'high' && !settings.shadows) settings.shadows = true;
        commit(key);
      };
    } else if (type === 'range') {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex;align-items:center;gap:8px;width:52%';
      el = document.createElement('input');
      el.type = 'range'; el.min = arg[0]; el.max = arg[1]; el.step = arg[2]; el.value = settings[key];
      el.style.width = '100%';
      const val = document.createElement('small');
      val.style.minWidth = '44px';
      val.textContent = fmt(settings[key]);
      el.oninput = () => { settings[key] = Number(el.value); val.textContent = fmt(settings[key]); if (key === 'volume') setVolume(settings.volume); };
      el.onchange = () => commit(key);
      wrap.append(el, val);
      row.appendChild(wrap);
      body.appendChild(row);
      continue;
    } else if (type === 'switch') {
      el = document.createElement('button');
      el.className = 'switch' + (settings[key] ? ' on' : '');
      el.onclick = () => { settings[key] = !settings[key]; el.classList.toggle('on', settings[key]); sfx.click(); commit(key); };
    } else {
      el = document.createElement('input');
      el.type = 'text'; el.value = settings[key] || ''; el.placeholder = 'ws://192.168.0.10:3000';
      el.onchange = () => { settings[key] = el.value.trim(); commit(key); };
    }
    row.appendChild(el);
    body.appendChild(row);
  }
  const btns = document.createElement('div');
  btns.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px';
  const reset = document.createElement('button');
  reset.className = 'btn'; reset.textContent = 'Сбросить настройки';
  reset.onclick = () => { Object.assign(settings, DEFAULT_SETTINGS); saveSettings(settings); applyControlMode(); onClose(); openSettings(settings, onChange, opts); onChange?.(); toast('Настройки сброшены'); };
  btns.appendChild(reset);
  if (opts.allowWipe) {
    const wipe = document.createElement('button');
    wipe.className = 'btn'; wipe.style.color = '#ff6b6b'; wipe.textContent = 'Удалить все данные';
    wipe.onclick = () => { if (confirm('Удалить все аккаунты и настройки на этом устройстве?')) { resetAll(); location.reload(); } };
    btns.appendChild(wipe);
  }
  body.appendChild(btns);

  function commit(key) {
    saveSettings(settings);
    if (needRestart.includes(key) && opts.inGame) toast('Качество графики применится полностью после перезахода');
    if (key === 'controlsMode' || key === 'mouseLock' || key === 'invertY' || key === 'pcHints') {
      applyControlMode();
      opts.onControlMode?.();
    }
    if (key === 'controlsMode') {
      // состав настроек зависит от режима — перерисуем окно
      onClose();
      openSettings(settings, onChange, opts);
    }
    onChange?.();
  }

  $('settings').classList.remove('hidden');
  $('settings-close').onclick = onClose;
  $('settings').onclick = (e) => { if (e.target.id === 'settings') onClose(); };
  window.addEventListener('keydown', onEsc, true);
}
