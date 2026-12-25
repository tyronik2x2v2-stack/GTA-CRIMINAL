// Админ-панель: список игроков онлайн и действия кнопками вместо команд в чате.
// Слежка — только камера: персонаж администратора остаётся на месте, а камерой
// управляют мышью вокруг наблюдаемого. Серверу слежка пишется в админ-чат (/spec).
import { G } from './state.js';
import { dialog, notify, confirmBox } from './ui.js';

class AdminPanel {
  constructor() { this.frozen = new Set(); }

  open() {
    if (!G.admin) { notify('Админ-панель доступна администраторам', 'err'); return; }
    const pl = G.player;
    const rows = [{ self: true, id: G.playerId, name: `${G.profile.name} (вы)` }];
    for (const r of G.remotes.values()) rows.push({ id: r.id, name: r.name || `Игрок ${r.id}`, ped: r });
    const items = rows.map((r) => ({
      label: r.name,
      right: r.self ? 'вы' : `${r.id} · ${Math.round(Math.hypot(r.ped.x - pl.x, r.ped.z - pl.z))} м`,
    }));
    const head = [];
    if (G.specPed) head.push({ label: '👁 Выйти из слежки', right: 'стоп', run: () => this.unspec() });
    if (G.admin >= 5) head.push({ label: '💰 Выдать общий PayDay всем', right: '/payday', run: () => { G.net?.cmd('payday', []); notify('Общий PayDay выдан всем игрокам онлайн', 'ok'); } });
    dialog({
      title: `Админ-панель · онлайн ${rows.length}`,
      text: 'Выберите игрока. Команды также работают в чате (/ahelp).',
      items: [...head, ...items],
    }).then((res) => {
      if (!res.ok) return;
      if (res.index < head.length) return head[res.index].run();
      this.actions(rows[res.index - head.length]);
    });
  }

  actions(r) {
    const cmd = (c, args = []) => G.net?.cmd(c, args);
    if (r.self) {
      dialog({
        title: r.name, items: [
          { label: '🛣 Поставить себя на дорогу', right: '/toroad' },
          ...(G.specPed ? [{ label: '👁 Выйти из слежки', right: 'стоп' }] : []),
        ],
      }).then((res) => {
        if (!res.ok) return;
        if (res.index === 0) cmd('toroad', []);
        else this.unspec();
      });
      return;
    }
    const id = String(r.id), frozen = this.frozen.has(r.id);
    dialog({
      title: r.name, items: [
        { label: '👁 Следить за игроком', right: 'камера' },
        { label: '➜ Лететь к нему', right: '/goto' },
        { label: '⬅ Подтянуть к себе', right: '/gethere' },
        { label: '🛣 Поставить на дорогу', right: '/toroad' },
        { label: frozen ? '🔥 Разморозить' : '❄ Заморозить', right: '/freeze' },
        { label: '👟 Пинок', right: '/slap' },
        { label: '📋 Подробнее', right: '/getstats' },
        { label: '🚪 Кикнуть', right: '/kick' },
      ],
    }).then((res) => {
      if (!res.ok) return;
      switch (res.index) {
        case 0: return this.spec(r);
        case 1: cmd('goto', [id]); break;
        case 2: cmd('gethere', [id]); break;
        case 3: cmd('toroad', [id]); break;
        case 4:
          if (frozen) { this.frozen.delete(r.id); cmd('unfreeze', [id]); }
          else { this.frozen.add(r.id); cmd('freeze', [id]); }
          break;
        case 5: cmd('slap', [id]); break;
        case 6: cmd('getstats', [id]); break;
        case 7:
          confirmBox('Кик', `Кикнуть ${r.name} с сервера?`, 'Кикнуть', 'Отмена')
            .then((ok) => { if (ok) cmd('kick', [id]); });
          break;
      }
    });
  }

  // слежка: персонаж остаётся на месте, камерой крутят вокруг наблюдаемого
  spec(r) {
    const pl = G.player, gp = G.gp;
    if (pl.vehicle) gp.exitVehicle(true);
    G.specPed = r.ped;
    G.specName = r.name;
    G.net?.cmd('spec', [String(r.id)]);
    notify(`Вы следите за ${r.name}. Камера — мышью. Выход: телефон → Админ → «Выйти из слежки»`, 'info', 4500);
  }

  unspec() {
    G.specPed = null; G.specName = null;
    notify('Слежка окончена', 'info');
  }
}

export const admp = new AdminPanel();
