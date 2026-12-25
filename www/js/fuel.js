// Реалистичная заправка, как просил владелец игры.
// Как это теперь работает на АЗС:
//   1) подъезжаете к заправке и останавливаете машину у колонки;
//   2) подходите к зданию АЗС, там выбираете номер колонки и сколько литров — и платите;
//   3) выходите к своей колонке и берёте пистолет за ручку;
//   4) подносите пистолет к баку своей машины и вставляете его — бак наполняется на глазах;
//   5) заправились — несёте пистолет и вешаете его обратно на колонку.
// Прежняя быстрая заправка никуда не делась: она осталась пунктом меню «Заправить быстро».
import * as THREE from '../lib/three.module.min.js';
import { G, fmtMoney, clamp } from './state.js';
import { chat } from './chat.js';
import { notify, dialog, confirmBox } from './ui.js';
import { sfx } from './audio.js';

const PER_LITRE = 3;   // цена литра
const FLOW = 9;        // литров в секунду по колонке
const PUMPS = 3;       // колонок на заправке

// ---------- модель колонки ----------
function pumpModel(n) {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: '#d8dde2', roughness: 0.5, metalness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: '#22262c', roughness: 0.7 });
  const red = new THREE.MeshStandardMaterial({ color: '#c0392b', roughness: 0.5 });
  const add = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); return b; };
  add(0.9, 1.9, 0.6, 0, 0.95, 0, body);            // корпус
  add(0.95, 0.12, 0.65, 0, 1.92, 0, red);          // козырёк
  add(0.62, 0.5, 0.06, 0, 1.35, 0.31, dark);       // экран
  add(0.5, 0.12, 0.08, 0, 0.95, 0.32, red);        // лоток пистолета
  const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 6), dark);
  hose.position.set(-0.5, 1.0, 0.1); hose.rotation.z = 0.25; g.add(hose);
  const noz = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.12), red);
  noz.position.set(-0.62, 1.5, 0.1); noz.name = 'nozzle'; g.add(noz);
  const leg = add(1.1, 0.12, 0.9, 0, 0.06, 0, dark); // основание
  g.userData.n = n;
  return g;
}

export class Fuel {
  constructor(gp) {
    this.gp = gp;
    this.pumps = [];     // все колонки на карте
    this.plan = null;    // оплаченная заправка: { poi, pump, litres }
    this.nozzle = false; // пистолет в руках
    this.filling = null; // идёт заправка: { v, left }
    this.nozzleMesh = null;
    this.built = false;
  }

  // Колонки ставятся у каждой заправки — на свободном месте, не на проезжей части. Земля вокруг игрока
  // догружается по мере езды, поэтому колонки не строятся все сразу, а появляются, когда игрок подъезжает
  // к заправке и под ней уже есть земля (точно так же ставятся банкоматы).
  build() {
    const w = G.world, pl = G.player;
    if (!w?.pois || !pl) return;
    this.done ||= new Set();
    for (const poi of w.pois) {
      if (poi.type !== 'gas' || !Number.isFinite(poi.x) || this.done.has(poi)) continue;
      if (Math.hypot(poi.x - pl.x, poi.z - pl.z) > 220) continue; // далеко — вернёмся позже
      if (w.loaded && !w.loaded(poi.x, poi.z)) continue;          // земля ещё не загружена
      const y0 = poi.y ?? w.groundY?.(poi.x, poi.z) ?? 0;
      let made = 0;
      for (let n = 0; n < PUMPS; n++) {
        const spot = this.pumpSpot(poi, y0, n);
        if (!spot) continue;
        made++;
        const m = pumpModel(n + 1);
        m.position.set(spot.x, spot.y, spot.z);
        m.rotation.y = spot.face;
        m.visible = false;
        G.scene.add(m);
        const pump = { id: this.pumps.length + 1, n: n + 1, poi, x: spot.x, y: spot.y, z: spot.z, m, r: 3.2 };
        this.pumps.push(pump);
        // точка действия у колонки: у каждой своё имя, чтобы было понятно, куда идти
        const pt = { x: spot.x, z: spot.z, y: spot.y, r: 3.4, label: `Колонка №${n + 1}`, fn: () => this.usePump(pump), pump };
        pump.pt = pt;
        this.gp.points.push(pt);
      }
      this.done.add(poi);
    }
  }

  // свободное место для колонки во дворе заправки
  pumpSpot(poi, y0, n) {
    const w = G.world, c = w.col;
    if (!c?.floor) { // родной город: ставим рядком вдоль здания
      const x = poi.x + 6 + n * 3.4, z = poi.z + 5;
      return { x, y: w.groundY?.(x, z) ?? y0, z, face: 0 };
    }
    for (let r = 4 + n * 2.5; r <= 16; r += 1.5) {
      for (let k = 0; k < 12; k++) {
        const a = k * Math.PI / 6, x = poi.x + Math.cos(a) * r, z = poi.z + Math.sin(a) * r;
        const f = c.floor(x, z, y0 + 2.4);
        if (f == null || Math.abs(f - y0) > 2) continue;
        if (c.collide(x, z, 0.8, f, 0.8, 2.1).hit) continue;
        if (w.isOnRoad?.(x, z)) continue; // колонка не стоит на проезжей части
        return { x, y: f, z, face: Math.atan2(poi.x - x, poi.z - z) };
      }
    }
    return null;
  }

  // ---------- меню здания АЗС ----------
  menu(poi) {
    const v = G.player.vehicle || this.myCarNear(poi);
    const need = v ? Math.max(0, Math.ceil(v.spec.tank - v.fuel)) : 0;
    const list = this.pumps.filter((p) => p.poi === poi);
    const items = [{ label: 'Заправиться у колонки', right: `${fmtMoney(PER_LITRE)} за литр` }, { label: 'Заправить быстро', right: 'как раньше' }];
    dialog({ title: 'АЗС', text: need ? `Бак: ${Math.round(v.fuel)} из ${v.spec.tank} л · не хватает ${need} л` : 'Машину поставьте у колонки и подходите сюда', items, ok: 'Выбрать' }).then((r) => {
      if (!r.ok) return;
      if (r.index === 1) { this.gp.fill(); return; }
      if (!v) { notify('Сначала поставьте машину у заправки', 'err'); return; }
      if (!list.length) { notify('На этой заправке нет свободных колонок', 'err'); return; }
      this.choosePump(poi, v, list, need);
    });
  }

  myCarNear(poi) {
    const pl = G.player;
    let best = null, bd = 30;
    for (const v of G.vehicles || []) {
      if (!v.own && v !== G.gp.ownedVeh) continue;
      const d = Math.hypot(v.x - poi.x, v.z - poi.z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  // выбор колонки и количества литров — как на настоящей заправке
  choosePump(poi, v, list, need) {
    dialog({ title: 'Выберите колонку', items: list.map((p) => ({ label: `Колонка №${p.n}`, right: this.plan?.pump === p ? 'ваша' : 'свободна' })), ok: 'Выбрать' }).then((r) => {
      if (!r.ok) return;
      const pump = list[r.index];
      const opts = [10, 20, 30, 40].filter((n) => n <= Math.max(need, 10));
      const items = [{ label: 'Полный бак', right: fmtMoney(this.gp.off(need * PER_LITRE)) }, ...opts.map((n) => ({ label: `${n} литров`, right: fmtMoney(this.gp.off(n * PER_LITRE)) }))];
      dialog({ title: `Колонка №${pump.n} · сколько залить?`, items, ok: 'Оплатить' }).then(async (r2) => {
        if (!r2.ok) return;
        const litres = r2.index === 0 ? need : opts[r2.index - 1];
        if (litres <= 0) { notify('Бак полон', 'info'); return; }
        const cost = this.gp.off(litres * PER_LITRE);
        if (!(await confirmBox('Оплата', `Колонка №${pump.n} · ${litres} л за ${fmtMoney(cost)}.\\nОплатить?`))) return;
        if (!this.gp.spend(cost)) return;
        G.biz?.sale?.(cost);
        this.plan = { poi, pump, litres, v };
        chat.me(G.profile.name, `оплатил ${litres} л на колонке №${pump.n}`);
        notify(`Оплачено. Идите к колонке №${pump.n} и возьмите пистолет`, 'ok', 4500);
        G.waypoint = { x: pump.x, z: pump.z };
      });
    });
  }

  // ---------- действия у колонки ----------
  usePump(pump) {
    const pl = G.player;
    if (this.filling) { notify('Заправка идёт, подождите', 'info'); return; }
    // пистолет в руках — вешаем обратно
    if (this.nozzle && this.plan?.pump === pump) { this.putBack(pump); return; }
    if (!this.plan || this.plan.pump !== pump) { notify(`Колонка №${pump.n}: оплатите заправку в здании АЗС`, 'info'); return; }
    if (this.nozzle) { notify('Пистолет уже у вас в руках', 'info'); return; }
    // берём пистолет
    this.nozzle = true;
    pl.anim = 'carry';
    this.showNozzle(true);
    notify(`Вы взяли пистолет с колонки №${pump.n}. Подойдите к баку своей машины`, 'ok', 4000);
    chat.me(G.profile.name, `снял пистолет с колонки №${pump.n}`);
    this.addCarPoint();
  }

  // пистолет в руках: у машины появляется действие «Вставить пистолет в бак»
  addCarPoint() {
    if (this.carPt) return;
    this.carPt = { x: 0, z: 0, y: 0, r: 3.6, label: 'Вставить пистолет в бак', car: true, fn: () => this.insert() };
    this.gp.points.push(this.carPt);
  }

  insert() {
    const v = this.plan?.v, pl = G.player;
    if (!v || !this.nozzle) { notify('Пистолета нет в руках', 'err'); return; }
    if (pl.vehicle) { notify('Выйдите из машины, чтобы вставить пистолет', 'err'); return; }
    if (Math.hypot(v.x - pl.x, v.z - pl.z) > 4.5) { notify('Подойдите вплотную к баку', 'err'); return; }
    this.filling = { v, left: this.plan.litres };
    pl.anim = 'carry';
    sfx.click?.();
    chat.me(G.profile.name, 'вставил пистолет в бак');
    notify('Заправка началась — подождите', 'info');
  }

  putBack(pump) {
    this.nozzle = false;
    this.plan = null;
    G.player.anim = 'walk';
    this.showNozzle(false);
    this.removeCarPoint();
    chat.me(G.profile.name, `повесил пистолет на колонку №${pump.n}`);
    notify('Пистолет на месте. Счастливой дороги!', 'ok');
  }

  removeCarPoint() {
    if (!this.carPt) return;
    const i = this.gp.points.indexOf(this.carPt);
    if (i >= 0) this.gp.points.splice(i, 1);
    this.carPt = null;
  }

  // пистолет в руке — простая модель, чтобы было видно, что он у вас
  showNozzle(on) {
    if (on && !this.nozzleMesh) {
      const m = new THREE.Group();
      const grip = new THREE.MeshStandardMaterial({ color: '#c0392b', roughness: 0.5 });
      const dark = new THREE.MeshStandardMaterial({ color: '#22262c', roughness: 0.7 });
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.1), grip); m.add(a);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.3, 6), dark); b.position.set(0, 0.2, 0); m.add(b);
      this.nozzleMesh = m;
      G.scene.add(m);
    }
    if (this.nozzleMesh) this.nozzleMesh.visible = !!on;
  }

  // ---------- каждый кадр ----------
  update(dt) {
    const pl = G.player, w = G.world;
    if ((this.buildT = (this.buildT || 0) + dt) > 1) { this.buildT = 0; this.build(); } // заправки достраиваются по мере подъезда
    // колонки видны только вблизи
    for (const p of this.pumps) p.m.visible = Math.hypot(p.x - pl.x, p.z - pl.z) < 90;
    // пистолет в руке ездит вместе с игроком
    if (this.nozzleMesh?.visible) {
      this.nozzleMesh.position.set(pl.x + Math.sin(pl.ry) * 0.35, pl.y + 1.05, pl.z + Math.cos(pl.ry) * 0.35);
      this.nozzleMesh.rotation.y = pl.ry;
    }
    // точка «вставить пистолет в бак» стоит у бака вашей машины
    if (this.carPt) {
      const v = this.plan?.v;
      if (!v || v.disposed || !this.nozzle) { this.removeCarPoint(); }
      else {
        this.carPt.x = v.x - Math.sin(v.ry) * (v.spec.len / 2 + 0.2);
        this.carPt.z = v.z - Math.cos(v.ry) * (v.spec.len / 2 + 0.2);
        this.carPt.y = v.y;
      }
    }
    // сама заправка
    if (this.filling) {
      const f = this.filling, v = f.v;
      if (!v || v.disposed) { this.filling = null; this.status(null); return; }
      const add = Math.min(f.left, FLOW * dt);
      v.fuel = Math.min(v.spec.tank, v.fuel + add);
      f.left -= add;
      if (v.fuel >= v.spec.tank - 0.01) f.left = 0;
      this.status(`заправка · осталось ${Math.ceil(f.left)} л · бак ${Math.round(v.fuel)} из ${v.spec.tank} л`);
      if (f.left <= 0) {
        this.filling = null;
        this.status(null);
        sfx.money?.();
        chat.me(G.profile.name, 'заправил бак до конца');
        notify('Бак заправлен. Уберите пистолет на колонку', 'ok', 4500);
      }
    }
  }

  status(text) {
    const bar = document.getElementById('job-bar'), t = document.getElementById('job-text'), pr = document.getElementById('job-prog');
    if (!bar || !t || G.job) return;
    if (!text) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    t.textContent = 'АЗС: ' + text;
    if (pr?.parentElement) pr.parentElement.classList.add('hidden');
  }
}
