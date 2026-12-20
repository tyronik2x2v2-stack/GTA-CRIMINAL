// Окно настроек (используется в лаунчере и в игре).
import { saveSettings, DEFAULT_SETTINGS, resetAll } from './storage.js';
import { $, toast } from './ui.js';
import { sfx, setVolume } from './audio.js';
import { input } from './input.js';
import { openLayoutEditor } from './layout.js';

const FIELDS = [
  ['g', 'Графика'],
  ['graphics', 'Качество графики', 'select', [['low', 'Низкое — максимум FPS'], ['medium', 'Среднее — баланс'], ['high', 'Высокое — красивее, тяжелее']]],
  ['drawDistance', 'Дальность прорисовки', 'range', [120, 500, 10], (v) => v + ' м'],
  ['shadows', 'Тени', 'switch'],
  ['showFps', 'Показывать FPS', 'switch'],
  ['g', 'Звук'],
  ['volume', 'Громкость', 'range', [0, 1, 0.05], (v) => Math.round(v * 100) + '%'],
  ['g', 'Управление'],
  ['camView', 'Вид камеры', 'select', [['fp', 'От первого лица'], ['close', 'Близко (по умолчанию)'], ['normal', 'Средне'], ['far', 'Далеко']]],
  ['sensitivity', 'Чувствительность камеры', 'range', [0.3, 2.5, 0.1], (v) => (+v).toFixed(1)],
  ['joystickSize', 'Размер джойстика', 'range', [0.7, 1.5, 0.05], (v) => Math.round(v * 100) + '%'],
  ['buttonsOpacity', 'Прозрачность кнопок', 'range', [0.3, 1, 0.05], (v) => Math.round(v * 100) + '%'],
  ['vibration', 'Вибрация', 'switch'],
  ['layout', 'Расположение и размер кнопок', 'button', 'Настроить', null, 'inGame'],
  ['g', 'Интерфейс'],
  ['chatLines', 'Строк чата', 'range', [3, 15, 1], (v) => v],
  ['chatSize', 'Размер шрифта чата', 'range', [0.8, 1.4, 0.05], (v) => Math.round(v * 100) + '%'],
  ['chatFade', 'Скрывать старые сообщения чата', 'range', [0, 60, 5], (v) => (+v ? 'через ' + v + ' с' : 'никогда')],
  ['chatTime', 'Время сообщений в чате', 'switch'],
  ['nametags', 'Ники над головами', 'switch'],
  ['g', 'Сеть'],
  ['serverUrl', 'Адрес своего сервера (ws://...)', 'text'],
];

export function openSettings(settings, onChange, opts = {}) {
  const body = $('settings-body');
  body.innerHTML = '';
  const prevInput = input.enabled;
  input.enabled = false;
  const needRestart = ['graphics'];
  for (const f of FIELDS) {
    if (f[0] === 'g') {
      const g = document.createElement('div');
      g.className = 'set-group';
      g.textContent = f[1];
      body.appendChild(g);
      continue;
    }
    const [key, label, type, arg, fmt, only] = f;
    if (only === 'inGame' && !opts.inGame) continue;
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
    } else if (type === 'button') {
      el = document.createElement('button');
      el.className = 'btn set-btn';
      el.textContent = arg;
      el.onclick = () => {
        sfx.click();
        $('settings').classList.add('hidden');
        openLayoutEditor(() => { input.enabled = prevInput || opts.inGame; });
      };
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
  reset.onclick = () => { Object.assign(settings, DEFAULT_SETTINGS); saveSettings(settings); openSettings(settings, onChange, opts); onChange?.(); toast('Настройки сброшены'); };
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
    onChange?.();
  }

  $('settings').classList.remove('hidden');
  $('settings-close').onclick = () => { $('settings').classList.add('hidden'); input.enabled = prevInput || opts.inGame; };
}
