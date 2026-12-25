// Иконка приложения и логотип загрузки. В новогодний сезон (15 декабря — 14 января) — новогодние:
// иконка вкладки, «на экран Домой» на iPhone, манифест для Android и логотип в меню.
// Игрок может выключить зимнее оформление в настройках — тогда возвращается обычная иконка.
// Файлы: icons/plain/, icons/ny/, img/logo-plain.jpg, img/logo-ny.jpg — обе версии (делает tools/make-icons.py);
// icons/icon-192.png, icons/icon-512.png, img/logo.jpg — активные для сборок, в сезон тоже новогодние.
const D = document;
const state = { ny: null };

function season(now = new Date()) {
  const m = now.getMonth(), d = now.getDate();
  return (m === 11 && d >= 15) || (m === 0 && d < 15);
}

// что выбрано игроком: настройки (G.settings, после загрузки) или их копия в localStorage
function allowed() {
  try {
    if (window.__vxSettings && window.__vxSettings.winter === false) return false;
    if (!window.__vxSettings && JSON.parse(localStorage.getItem('crp_settings') || '{}').winter === false) return false;
  } catch {}
  return true;
}

// Chrome запоминает иконку установленного приложения при установке, а манифест меняется только
// если его тег вставлен заново — поэтому при смене иконки тег манифеста заменяется целиком
function setManifest(ny) {
  const href = ny ? 'manifest-ny.webmanifest' : 'manifest.webmanifest';
  const old = D.querySelector('link[rel="manifest"]');
  if (old && old.getAttribute('href') === href && !old.dataset.vxIcon) return;
  const l = D.createElement('link');
  l.rel = 'manifest'; l.href = href; l.dataset.vxIcon = ny ? 'ny' : 'plain';
  if (old) old.replaceWith(l); else D.head.appendChild(l);
}

function setIcon(rel, href, sizes) {
  let l = D.querySelector(`link[rel="${rel}"]${sizes ? `[sizes="${sizes}"]` : ''}`);
  if (!l) {
    l = D.createElement('link'); l.rel = rel; if (sizes) l.sizes = sizes; D.head.appendChild(l);
  }
  if (l.getAttribute('href') !== href) l.setAttribute('href', href);
}

// on — новогодняя иконка или обычная (null — решить по сезону и настройке)
export function applyAppIcon(on = null) {
  const ny = on == null ? season() && allowed() : !!on;
  if (ny === state.ny) return ny;
  state.ny = ny;
  const v = (window.VX_VERSION ? '?v=' + window.VX_VERSION : '');
  setIcon('icon', ny ? 'icons/ny/icon-192.png' : 'icons/plain/icon-192.png', '192x192');
  setIcon('icon', ny ? 'icons/ny/icon-512.png' : 'icons/plain/icon-512.png', '512x512');
  setIcon('apple-touch-icon', ny ? 'icons/ny/icon-192.png' : 'icons/plain/icon-192.png');
  setManifest(ny);
  for (const img of D.querySelectorAll('img[src*="img/logo"]')) {
    img.src = (ny ? 'img/logo-ny.jpg' : 'img/logo-plain.jpg') + v;
  }
  D.documentElement.classList.toggle('ny-icon', ny);
  return ny;
}

// зовётся, когда настройки загружены или игрок переключил «Зима: снег и украшения»
export function syncAppIcon(settings) {
  window.__vxSettings = settings || null;
  state.ny = null;
  return applyAppIcon();
}

if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', () => applyAppIcon());
else applyAppIcon();

// настройки могли поменяться в другой вкладке
window.addEventListener('storage', (e) => { if (e.key === 'crp_settings') { state.ny = null; applyAppIcon(); } });
