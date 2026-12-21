// Запрос разрешения на системные push-уведомления VEXORIUM.
// Реальная доставка удалённых push требует backend + VAPID; здесь настраивается согласие устройства.
const KEY = 'vx_notifications_prompt_seen';
const $ = (id) => document.getElementById(id);

function styles() {
  if ($('vx-notify-style')) return;
  const s = document.createElement('style'); s.id = 'vx-notify-style';
  s.textContent = '#vx-notify{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.78);display:grid;place-items:center;padding:20px;font-family:system-ui,sans-serif}#vx-notify[hidden]{display:none}#vx-notify .card{width:min(420px,100%);padding:24px;border:1px solid #39313a;border-top:3px solid #ff3045;border-radius:18px;background:#11131b;color:#fff;box-shadow:0 20px 70px #000}#vx-notify h2{margin:0 0 10px;font-size:21px}#vx-notify p{color:#c4c5ce;line-height:1.5;font-size:14px}#vx-notify button{width:100%;padding:13px;margin-top:9px;border:0;border-radius:10px;font-weight:800;background:#ff3045;color:#fff}#vx-notify button.secondary{background:#292b35;color:#ddd}#vx-notify .hint{font-size:12px;color:#a9aab5}';
  document.head.appendChild(s);
}
function panel() {
  let root = $('vx-notify'); if (root) return root;
  styles(); root = document.createElement('div'); root.id = 'vx-notify'; root.hidden = true;
  root.innerHTML = '<div class="card" role="dialog" aria-modal="true" aria-labelledby="vx-notify-title"><h2 id="vx-notify-title">Уведомления VEXORIUM</h2><p id="vx-notify-copy">Разрешите уведомления, чтобы узнавать о важных обновлениях игры.</p><p class="hint" id="vx-notify-hint">Уведомления можно отключить в настройках устройства.</p><button id="vx-notify-allow">Разрешить уведомления</button><button class="secondary" id="vx-notify-later">Не сейчас</button></div>';
  document.body.appendChild(root);
  $('vx-notify-later').onclick = () => { root.hidden = true; };
  $('vx-notify-allow').onclick = async () => {
    const btn = $('vx-notify-allow'); btn.disabled = true;
    try {
      if (!('Notification' in window)) throw new Error('Уведомления не поддерживаются этим приложением.');
      if (Notification.permission === 'granted') { root.hidden = true; return; }
      if (Notification.permission === 'denied') {
        $('vx-notify-copy').textContent = 'Ранее доступ был запрещён. Разрешите уведомления вручную в настройках браузера или устройства, затем вернитесь в игру.';
        $('vx-notify-hint').textContent = 'На iPhone сначала добавьте игру на экран «Домой», затем проверьте Настройки → Уведомления.';
        btn.textContent = 'Понятно'; btn.onclick = () => { root.hidden = true; }; return;
      }
      const result = await Notification.requestPermission();
      if (result === 'granted') { localStorage.setItem(KEY, '1'); root.hidden = true; }
      else {
        $('vx-notify-copy').textContent = 'Доступ не включён. При следующем запуске игры мы снова покажем это предложение. Если система больше не показывает запрос, включите разрешение в настройках устройства.';
        $('vx-notify-hint').textContent = 'Вы можете продолжить играть без уведомлений.';
        btn.textContent = 'Закрыть'; btn.onclick = () => { root.hidden = true; };
      }
    } catch (e) {
      $('vx-notify-copy').textContent = e.message || 'Не удалось запросить разрешение.';
      btn.textContent = 'Закрыть'; btn.onclick = () => { root.hidden = true; };
    } finally { btn.disabled = false; }
  };
  return root;
}

export function offerNotificationPermission() {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'granted') return;
  const root = panel();
  if (Notification.permission === 'denied') {
    $('vx-notify-copy').textContent = 'Доступ к уведомлениям запрещён. Чтобы получать новости об обновлениях, включите уведомления в настройках браузера или устройства.';
    $('vx-notify-hint').textContent = 'Системный запрос после отказа может быть недоступен. Игра будет напоминать об этом при каждом запуске.';
    $('vx-notify-allow').textContent = 'Как включить';
    $('vx-notify-allow').onclick = () => {
      $('vx-notify-copy').textContent = 'Откройте настройки устройства → Уведомления → браузер или VEXORIUM и разрешите уведомления. На iPhone веб-уведомления доступны для приложения, добавленного на экран «Домой».';
      $('vx-notify-allow').textContent = 'Понятно'; $('vx-notify-allow').onclick = () => { root.hidden = true; };
    };
  }
  root.hidden = false;
}
