// Звуковой движок Vexorium: настоящие записанные звуки (assets/sfx/*.m4a, см. CREDITS.md),
// загружаемые лениво после первого жеста пользователя; пока сэмпл не загружен (или формат
// не поддерживается) — играет прежний синтезированный вариант (WebAudio).
// Шина: звуки → (сухой + отправка в реверб) → компрессор → громкость → динамики.
import * as SA from './gtasound.js'; // звуки GTA SA (если скачана закрытая часть)
let ctx = null;
let master = null; // общая громкость
let bus = null;    // вход в компрессор
let verb = null;   // вход реверберации
let engine = null;
let volume = 0.7;
let NOISE = null;  // 2 с белого шума (переиспользуется)
let BROWN = null;  // «коричневый» шум для гула

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = volume;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
  bus = ctx.createGain();
  bus.connect(comp).connect(master).connect(ctx.destination);
  // реверберация: синтетический импульсный отклик (затухающий стерео-шум)
  const conv = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 1.6);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 60 ? i / 60 : 1);
  }
  conv.buffer = ir;
  verb = ctx.createGain();
  verb.gain.value = 0.32;
  const vf = ctx.createBiquadFilter(); vf.type = 'lowpass'; vf.frequency.value = 5000;
  verb.connect(vf).connect(conv).connect(bus);
  NOISE = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = NOISE.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  BROWN = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const bd = BROWN.getChannelData(0);
  let last = 0;
  for (let i = 0; i < bd.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = last * 3.5; }
  loadSamples();
  SA.initGtaSound(ctx, out);
  if (wantMusic) menuMusic(true);
}

export const audioCtx = () => { if (!ctx) initAudio(); return ctx; };

export function setVolume(v) {
  volume = v;
  if (master) master.gain.value = v;
}

// ---------- примитивы ----------
const now = () => ctx.currentTime;
function out(node, wet = 0.15, pan = 0) {
  let n = node;
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; n.connect(p); n = p; }
  n.connect(bus);
  if (wet > 0) { const s = ctx.createGain(); s.gain.value = wet; n.connect(s).connect(verb); }
}

// Тон с огибающей: a — атака, d — спад до нуля
function tone(freq, { type = 'sine', gain = 0.2, a = 0.004, d = 0.2, slide = 0, delay = 0, wet = 0.15, pan = 0, detune = 0 } = {}) {
  if (!ctx) return;
  const t = now() + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.detune.value = detune;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + a + d);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  o.connect(g);
  out(g, wet, pan);
  o.start(t);
  o.stop(t + a + d + 0.05);
}

// Колокольчик / металл: несколько негармонических обертонов
function bell(freq, { gain = 0.12, d = 0.9, delay = 0, wet = 0.35, ratios = [1, 2.0, 2.76, 5.4], pan = 0 } = {}) {
  ratios.forEach((r, i) => tone(freq * r, { gain: gain / (1 + i * 0.9), d: d / (1 + i * 0.6), delay, wet, pan, a: 0.002 }));
}

// Отфильтрованный шум: type фильтра, частота (можно сдвигать), q
function noise({ dur = 0.2, gain = 0.3, type = 'lowpass', freq = 800, freq2 = 0, q = 0.8, a = 0.003, delay = 0, wet = 0.1, pan = 0, buf = null } = {}) {
  if (!ctx) return;
  const t = now() + delay;
  const src = ctx.createBufferSource();
  src.buffer = buf || NOISE;
  const f = ctx.createBiquadFilter();
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (freq2) f.frequency.exponentialRampToValueAtTime(freq2, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
  src.connect(f).connect(g);
  out(g, wet, pan);
  src.start(t, Math.random() * 1.5);
  src.stop(t + a + dur + 0.05);
}

// Глухой удар (кик): синус с быстрым падением частоты
const thump = (f = 110, gain = 0.5, d = 0.18, delay = 0) => tone(f, { gain, d, slide: -f * 0.6, delay, wet: 0.05, a: 0.002 });

const synth = {
  // интерфейс
  click: () => { noise({ dur: 0.025, gain: 0.12, type: 'bandpass', freq: 3800, q: 2, wet: 0 }); tone(1900, { gain: 0.035, d: 0.04, wet: 0 }); },
  open: () => { tone(660, { gain: 0.1, d: 0.25, type: 'triangle' }); tone(990, { gain: 0.08, d: 0.3, type: 'triangle', delay: 0.07 }); tone(1320, { gain: 0.03, d: 0.3, delay: 0.07 }); },
  error: () => { tone(196, { type: 'triangle', gain: 0.16, d: 0.16 }); tone(147, { type: 'triangle', gain: 0.16, d: 0.25, delay: 0.13 }); noise({ dur: 0.05, gain: 0.05, freq: 400 }); },
  msg: () => { tone(1568, { gain: 0.06, d: 0.12, wet: 0.2 }); tone(2093, { gain: 0.04, d: 0.18, delay: 0.06, wet: 0.2 }); },
  // деньги: касса — «дзынь» + звон монет
  money: () => {
    bell(2350, { gain: 0.1, d: 0.7 });
    for (let i = 0; i < 6; i++) bell(3000 + Math.random() * 2500, { gain: 0.03, d: 0.15, delay: 0.06 + i * 0.035 + Math.random() * 0.02, ratios: [1, 1.5, 2.3], wet: 0.2, pan: Math.random() * 0.6 - 0.3 });
    noise({ dur: 0.08, gain: 0.06, type: 'highpass', freq: 5000, delay: 0.05 });
  },
  // повышение уровня: колокольный арпеджио + мерцание
  levelup: () => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { bell(f, { gain: 0.11, d: 1.2, delay: i * 0.11, wet: 0.45 }); tone(f / 2, { type: 'triangle', gain: 0.05, d: 0.5, delay: i * 0.11 }); });
    noise({ dur: 1.0, gain: 0.04, type: 'highpass', freq: 7000, delay: 0.3, wet: 0.6 });
  },
  checkpoint: () => { bell(1174.7, { gain: 0.1, d: 0.6 }); bell(1568, { gain: 0.09, d: 0.8, delay: 0.09 }); },
  // дверь: щелчок защёлки + глухой хлопок
  door: () => { noise({ dur: 0.03, gain: 0.15, type: 'bandpass', freq: 2500, q: 3 }); thump(80, 0.45, 0.22, 0.05); noise({ dur: 0.2, gain: 0.18, freq: 350, delay: 0.05, wet: 0.25 }); },
  // удар / попадание
  hit: () => { thump(70, 0.6, 0.25); noise({ dur: 0.25, gain: 0.35, freq: 900, freq2: 200, wet: 0.15 }); },
  // кирка по камню: металлический лязг + осыпь
  mine: () => {
    bell(1800 + Math.random() * 300, { gain: 0.08, d: 0.25, ratios: [1, 2.6, 4.1], wet: 0.25 });
    noise({ dur: 0.06, gain: 0.3, type: 'bandpass', freq: 3000, q: 1.5 });
    for (let i = 0; i < 4; i++) noise({ dur: 0.05, gain: 0.08, type: 'bandpass', freq: 1500 + Math.random() * 2000, q: 2, delay: 0.08 + i * 0.05 + Math.random() * 0.03 });
  },
  // автомобильный сигнал: два аккорда через «рупор»
  horn: () => {
    if (!ctx) return;
    const t = now();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 1.2;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.14, t + 0.02); g.gain.setValueAtTime(0.14, t + 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    for (const fr of [415, 523]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = fr; o.connect(f); o.start(t); o.stop(t + 0.55); }
    f.connect(g); out(g, 0.12);
  },
  // центральный замок: «пик-пик» + щелчок
  lock: () => { tone(2200, { type: 'square', gain: 0.04, d: 0.06, wet: 0.2 }); tone(2200, { type: 'square', gain: 0.04, d: 0.06, delay: 0.12, wet: 0.2 }); noise({ dur: 0.04, gain: 0.15, type: 'bandpass', freq: 1200, q: 2, delay: 0.02 }); },
  // удар кулаком: низ + «шлепок»
  punch: () => { thump(95, 0.55, 0.14); noise({ dur: 0.07, gain: 0.4, type: 'bandpass', freq: 1400, q: 0.9 }); noise({ dur: 0.12, gain: 0.2, freq: 500 }); },
  // взмах: свист воздуха
  shot: (far = false) => { const g = far ? 0.35 : 1; thump(70, 0.9 * g, 0.18); noise({ dur: 0.09, gain: 0.75 * g, type: 'highpass', freq: 900, wet: 0.45 }); noise({ dur: 0.35, gain: 0.3 * g, freq: 1600, freq2: 300, wet: 0.5 }); },
  reload: () => { noise({ dur: 0.05, gain: 0.25, type: 'bandpass', freq: 2600, q: 3 }); noise({ dur: 0.06, gain: 0.3, type: 'bandpass', freq: 1800, q: 3, delay: 0.35 }); },
  swing: () => noise({ dur: 0.18, gain: 0.16, type: 'bandpass', freq: 600, freq2: 2600, q: 1.4, a: 0.04 }),
  // сирена (вызывается каждые 0.5 с, up — направление свипа, k — громкость по расстоянию)
  siren: (up, k = 1) => {
    if (!ctx) return;
    const t = now();
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(up ? 620 : 1250, t);
    o.frequency.linearRampToValueAtTime(up ? 1250 : 620, t + 0.5);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.03 * k, t); g.gain.setValueAtTime(0.03 * k, t + 0.48); g.gain.linearRampToValueAtTime(0.0001, t + 0.52);
    o.connect(f).connect(g); out(g, 0.3);
    o.start(t); o.stop(t + 0.55);
  },
  // розыск: тревожный аккорд с пульсацией
  wanted: () => { [0, 0.22].forEach((dl) => { tone(110, { type: 'sawtooth', gain: 0.07, d: 0.2, delay: dl, wet: 0.3 }); tone(155.6, { type: 'sawtooth', gain: 0.06, d: 0.2, delay: dl, wet: 0.3 }); thump(60, 0.4, 0.2, dl); }); },
  // еда: хруст
  eat: () => { for (let k = 0; k < 2; k++) for (let i = 0; i < 4; i++) noise({ dur: 0.03, gain: 0.14, type: 'bandpass', freq: 1800 + Math.random() * 2500, q: 1.5, delay: k * 0.28 + i * 0.03 + Math.random() * 0.02, wet: 0 }); },
  // шаг (run — бег), чередование левая/правая
  step: (run = false) => {
    stepAlt = !stepAlt;
    const p = stepAlt ? -0.15 : 0.15;
    noise({ dur: run ? 0.07 : 0.05, gain: run ? 0.09 : 0.055, type: 'bandpass', freq: 700 + Math.random() * 400, q: 1.1, wet: 0.05, pan: p });
    thump(run ? 75 : 65, run ? 0.12 : 0.07, 0.06);
  },
  glass: () => { noise({ dur: 0.35, gain: 0.3, type: 'highpass', freq: 4500, wet: 0.2 }); for (let i = 0; i < 7; i++) bell(2600 + Math.random() * 3200, { gain: 0.04, d: 0.12, delay: i * 0.03 + Math.random() * 0.03, ratios: [1, 1.7, 2.9], wet: 0.2, pan: Math.random() * 0.8 - 0.4 }); },
  explode: () => { thump(48, 1, 0.9); thump(90, 0.7, 0.5, 0.03); noise({ dur: 1.6, gain: 0.7, type: 'lowpass', freq: 900, freq2: 90, wet: 0.35 }); noise({ dur: 0.4, gain: 0.45, freq: 2500, freq2: 400, wet: 0.2 }); },
  tire: () => { noise({ dur: 0.35, gain: 0.35, type: 'bandpass', freq: 1800, freq2: 500, q: 1.2, wet: 0.1 }); thump(110, 0.35, 0.12); },
};
let stepAlt = false;

// ---------- двигатель (синтез, запасной вариант) ----------
// Пила + саб-синус + шум «выхлопа» через перегруз и фильтр, обороты зависят от скорости и передачи.
function shaper() {
  const ws = ctx.createWaveShaper();
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * 2.5); }
  ws.curve = c;
  return ws;
}
function synthEngine(on, speed = 0) {
  if (on && !engine) {
    const t = now();
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'sine';
    const o3 = ctx.createOscillator(); o3.type = 'sawtooth'; o3.detune.value = 14;
    const nz = ctx.createBufferSource(); nz.buffer = BROWN; nz.loop = true;
    const ng = ctx.createGain(); ng.gain.value = 0.5;
    const mix = ctx.createGain(); mix.gain.value = 0.5;
    const ws = shaper();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; f.Q.value = 2;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
    o.connect(mix); o2.connect(mix); o3.connect(mix); nz.connect(ng).connect(mix);
    mix.connect(ws).connect(f).connect(g);
    out(g, 0.06);
    o.start(); o2.start(); o3.start(); nz.start();
    // стартер
    noise({ dur: 0.35, gain: 0.12, type: 'bandpass', freq: 300, q: 3 });
    engine = { synth: true, o, o2, o3, nz, f, g };
  }
  if (!on && engine) {
    const e = engine;
    e.g.gain.setTargetAtTime(0, now(), 0.12);
    setTimeout(() => { try { e.o.stop(); e.o2.stop(); e.o3.stop(); e.nz.stop(); } catch {} }, 600);
    engine = null;
    return;
  }
  if (engine) {
    const s = Math.abs(speed);
    const gear = Math.min(4, Math.floor(s / 10));
    const rpm = 32 + (s - gear * 10) * 4.2 + gear * 7; // основная частота «цилиндров»
    const t = now();
    engine.o.frequency.setTargetAtTime(rpm, t, 0.06);
    engine.o3.frequency.setTargetAtTime(rpm * 2, t, 0.06);
    engine.o2.frequency.setTargetAtTime(rpm * 0.5, t, 0.06);
    engine.f.frequency.setTargetAtTime(380 + rpm * 9, t, 0.08);
    engine.g.gain.setTargetAtTime(0.09 + Math.min(0.08, s / 300), t, 0.1);
  }
}

// ---------- шум города (синтез, запасной вариант) ----------
// Далёкий гул улиц + ветер; днём иногда птицы, ночью сверчки.
let amb = null, ambT = 0;
function synthAmbience(on, { night = false, dt = 0, inCar = false } = {}) {
  if (on && !amb) {
    const src = ctx.createBufferSource(); src.buffer = BROWN; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f).connect(g); out(g, 0.2);
    src.start();
    amb = { synth: true, src, g };
  }
  if (!on && amb) { const a = amb; a.g.gain.setTargetAtTime(0, now(), 0.3); setTimeout(() => { try { a.src.stop(); } catch {} }, 1500); amb = null; return; }
  if (!amb) return;
  amb.g.gain.setTargetAtTime(inCar ? 0.05 : 0.11, now(), 0.5);
  ambT -= dt;
  if (ambT <= 0 && !inCar) {
    ambT = 3 + Math.random() * 6;
    const pan = Math.random() * 1.4 - 0.7;
    if (night) {
      for (let i = 0; i < 6; i++) tone(4200 + Math.random() * 300, { gain: 0.012, d: 0.04, delay: i * 0.07, wet: 0.4, pan });
    } else {
      const base = 2400 + Math.random() * 1500;
      for (let i = 0; i < 3 + Math.floor(Math.random() * 3); i++) tone(base * (1 + Math.random() * 0.2), { gain: 0.018, d: 0.08, slide: 600 + Math.random() * 800, delay: i * 0.13, wet: 0.45, pan });
    }
  }
}

// ---------- музыка меню (синтез, запасной вариант) ----------
// Медленный синт-пэд и бас по кругу аккордов (Am – F – C – G) с тихим арпеджио.
let wantMusic = false, music = null;
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
function synthMusic(on) {
  if (on && !music) {
    const g = ctx.createGain(); g.gain.value = 0;
    g.gain.setTargetAtTime(0.55, now(), 1.5);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    g.connect(lp); out(lp, 0.5);
    music = { synth: true, g, step: 0, next: now() + 0.1, timer: null };
    const BAR = 3.2;
    const tick = () => {
      if (!music) return;
      while (music.next < now() + 0.5) {
        const ch = CHORDS[music.step % 4], t0 = music.next - now();
        // пэд: по две слегка расстроенные пилы на ноту через мягкую огибающую
        for (const m of ch) for (const dt of [-7, 7]) pad(mtof(m), t0, BAR, dt, music.g);
        pad(mtof(ch[0] - 24), t0, BAR, 0, music.g, 'triangle', 0.09);
        // арпеджио
        [0, 1, 2, 1, 0, 2, 1, 2].forEach((k, i) => { if (Math.random() < 0.8) pluck(mtof(ch[k] + 12), t0 + i * (BAR / 8), music.g); });
        music.step++; music.next += BAR;
      }
      music.timer = setTimeout(tick, 200);
    };
    tick();
  }
  if (!on && music) {
    const m = music; music = null;
    if (m.timer) clearTimeout(m.timer);
    if (m.src) setTimeout(() => { try { m.src.stop(); } catch {} }, 2500);
    m.g.gain.setTargetAtTime(0, now(), 0.4);
    setTimeout(() => m.g.disconnect(), 3000);
  }
}
function pad(f, delay, dur, detune, dest, type = 'sawtooth', gain = 0.022) {
  const t = now() + delay;
  const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + dur * 0.35); g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.05);
  o.connect(lp).connect(g).connect(dest);
  o.start(t); o.stop(t + dur * 1.1);
}
function pluck(f, delay, dest) {
  const t = now() + delay;
  const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.035, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  o.connect(g).connect(dest);
  o.start(t); o.stop(t + 0.65);
}

// =====================================================================
// ---------- настоящие звуки: загрузка и воспроизведение сэмплов ----------
// Файлы лежат в assets/sfx/<имя>[_N].m4a (моно AAC, музыка — стерео). Число — сколько вариантов.
const SFX_DIR = new URL('../assets/sfx/', import.meta.url).href;
const BANK = {
  // интерфейс и музыка меню — первыми
  music_menu: 0, click: 2, open: 0, error: 0, confirm: 0, msg: 0, phone: 0, coins: 2, coin_drop: 0, levelup: 0, checkpoint: 0,
  // персонаж и бой
  step_walk: 5, step_run: 5, punch: 4, punch_hard: 2, swing: 4,
  shot_pistol: 3, shot_smg: 1, shot_rifle: 2, shot_shotgun: 2, reload: 0, empty: 0, shell: 2,
  // транспорт и мир
  car_door_open: 0, car_door_close: 0, car_start: 0, engine_idle: 0, engine_high: 0, lock: 0, crash: 2, glass: 0, mine: 3,
  amb_city: 0, amb_night: 0,
};
// Зацикленные: обрезаем тишину по краям и сшиваем конец с началом кроссфейдом (с), чтобы не было щелчка.
const LOOPS = { engine_idle: 0.12, engine_high: 0.12, amb_city: 2, amb_night: 2, music_menu: 0 };
const buffers = {};             // имя → [AudioBuffer, ...]
const failed = new Set();
const stats = { sample: {}, synth: {} };
let loadState = 'idle';          // idle | loading | done | off
const lastPick = {};

function canUseSamples() {
  try {
    const a = document.createElement('audio');
    return !!a.canPlayType && a.canPlayType('audio/mp4; codecs="mp4a.40.2"') !== '';
  } catch { return false; }
}

function prepLoop(buf, xf) {
  const sr = buf.sampleRate, ch = buf.numberOfChannels;
  const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  // обрезка почти-тишины по краям (паддинг кодека), не больше 0.1 с
  const lim = Math.floor(sr * 0.1), th = 1e-4;
  const loud = (i) => data.some((d) => Math.abs(d[i]) > th);
  let a = 0; while (a < lim && !loud(a)) a++;
  let b = buf.length - 1; while (buf.length - 1 - b < lim && b > a && !loud(b)) b--;
  const L = b - a + 1;
  const F = Math.min(Math.floor(xf * sr), Math.floor(L / 3));
  const out = ctx.createBuffer(ch, L - F, sr);
  for (let c = 0; c < ch; c++) {
    const d = data[c], o = out.getChannelData(c);
    for (let i = 0; i < L - F; i++) o[i] = d[a + i];
    // начало петли = вход начала + хвост (равномощный кроссфейд) → стык конца с началом непрерывен
    for (let i = 0; i < F; i++) { const t = i / F; o[i] = d[a + i] * Math.sqrt(t) + d[a + L - F + i] * Math.sqrt(1 - t); }
  }
  return out;
}

async function loadOne(name) {
  const n = BANK[name];
  const files = n ? Array.from({ length: n }, (_, i) => `${name}_${i + 1}`) : [name];
  const list = [];
  for (const f of files) {
    try {
      const res = await fetch(SFX_DIR + f + '.m4a');
      if (!res.ok) throw new Error(res.status);
      const ab = await res.arrayBuffer();
      let buf = await new Promise((ok, bad) => { const p = ctx.decodeAudioData(ab, ok, bad); if (p && p.catch) p.catch(bad); });
      if (name in LOOPS) buf = prepLoop(buf, LOOPS[name]);
      list.push(buf);
    } catch (e) { /* вариант не загрузился — останется синтез */ }
  }
  if (list.length) buffers[name] = list; else failed.add(name);
  onLoaded(name);
}

async function loadSamples() {
  if (loadState !== 'idle' || !ctx) return;
  if (!canUseSamples()) { loadState = 'off'; return; }
  loadState = 'loading';
  const queue = Object.keys(BANK);
  const worker = async () => { while (queue.length) await loadOne(queue.shift()); };
  await Promise.all([worker(), worker(), worker(), worker()]);
  loadState = 'done';
}

// Как только загрузилось то, что уже звучит синтезом, — подменяем на запись.
function onLoaded(name) {
  if (name === 'music_menu') { if (wantMusic && (!music || music.synth)) { if (music) synthMusic(false); menuMusic(true); } else if (wantMusic && !music && failed.has(name)) synthMusic(true); }
}

function has(name) { return !!buffers[name]; }
function pick(name) {
  const l = buffers[name];
  if (l.length === 1) return l[0];
  let i = Math.floor(Math.random() * l.length);
  if (i === lastPick[name]) i = (i + 1) % l.length;
  lastPick[name] = i;
  return l[i];
}

// Проиграть сэмпл через общую цепочку (панорама, реверб). Возвращает источник или null, если сэмпла нет.
function play(name, { gain = 0.6, rate = 0, pitch = 0.05, pan = 0, wet = 0.12, delay = 0, lowpass = 0, loop = false, dest = null } = {}) {
  if (!ctx || !has(name)) return null;
  const t = now() + delay;
  const src = ctx.createBufferSource();
  src.buffer = pick(name);
  src.loop = loop;
  src.playbackRate.value = rate || 1 + (Math.random() * 2 - 1) * pitch;
  const g = ctx.createGain(); g.gain.value = gain;
  let n = src;
  if (lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass; n.connect(f); n = f; }
  n.connect(g);
  if (dest) g.connect(dest); else out(g, wet, pan);
  src.start(t);
  src.onended = () => { try { g.disconnect(); } catch {} };
  stats.sample[name] = (stats.sample[name] || 0) + 1;
  return src;
}
// Сэмпл, а если его ещё нет — синтезированный вариант
function either(name, opts, fallbackKey, ...args) {
  if (play(name, opts)) return;
  stats.synth[fallbackKey] = (stats.synth[fallbackKey] || 0) + 1;
  synth[fallbackKey]?.(...args);
}

// ---------- публичные звуки (имена прежние) ----------
const SHOT_KIND = { pistol: 'pistol', glock: 'pistol', deagle: 'pistol', revolver: 'pistol', colt: 'pistol',
  smg: 'smg', uzi: 'smg', mp5: 'smg', tec9: 'smg',
  rifle: 'rifle', ak: 'rifle', ak47: 'rifle', m4: 'rifle', assault: 'rifle', sniper: 'rifle', carbine: 'rifle',
  shotgun: 'shotgun', pump: 'shotgun', sawnoff: 'shotgun' };
let stepAlt2 = false;
export const sfx = {
  click: () => either('click', { gain: 0.35, wet: 0, pitch: 0.03 }, 'click'),
  open: () => either('open', { gain: 0.32, wet: 0.05, pitch: 0.02 }, 'open'),
  error: () => either('error', { gain: 0.4, wet: 0.05, pitch: 0 }, 'error'),
  msg: () => either('msg', { gain: 0.4, wet: 0.1, pitch: 0 }, 'msg'),
  phone: () => either('phone', { gain: 0.45, wet: 0.1, pitch: 0 }, 'msg'),
  confirm: () => either('confirm', { gain: 0.4, wet: 0.1, pitch: 0 }, 'checkpoint'),
  // банкомат печатает чек: стрекот печатающей головки и шелест бумаги
  paper: () => { if (!ctx) return; for (let i = 0; i < 7; i++) noise({ dur: 0.035, gain: 0.05, type: 'bandpass', freq: 2400 + Math.random() * 900, q: 3, delay: i * 0.055, wet: 0 }); noise({ dur: 0.22, gain: 0.07, type: 'highpass', freq: 3200, freq2: 5200, delay: 0.42, wet: 0.05 }); },
  // деньги: звон монет (иногда — монета падает сверху)
  money: () => {
    if (!play('coins', { gain: 0.55, wet: 0.08 })) { stats.synth.money = (stats.synth.money || 0) + 1; return synth.money(); }
    if (Math.random() < 0.5) play('coin_drop', { gain: 0.3, wet: 0.15, delay: 0.12 });
  },
  levelup: () => either('levelup', { gain: 0.55, wet: 0.2, pitch: 0 }, 'levelup'),
  checkpoint: () => either('checkpoint', { gain: 0.45, wet: 0.15, pitch: 0 }, 'checkpoint'),
  // дверь машины (kind: 'open' | 'close', по умолчанию — хлопок закрытия)
  door: (kind = 'close') => either(kind === 'open' ? 'car_door_open' : 'car_door_close', { gain: 0.6, wet: 0.12 }, 'door'),
  hit: () => SA.gplay('hit_hard', { gain: 0.8 }) || either('punch_hard', { gain: 0.75, wet: 0.08 }, 'hit'),
  mine: () => either('mine', { gain: 0.5, wet: 0.2, pitch: 0.08 }, 'mine'),
  horn: (v, at) => { if (SA.horn(v || null, at)) return; stats.synth.horn = (stats.synth.horn || 0) + 1; synth.horn(); },
  lock: () => either('lock', { gain: 0.6, wet: 0.08 }, 'lock'),
  punch: () => SA.gplay('punch', { gain: 0.8 }) || either('punch', { gain: 0.8, wet: 0.06, pitch: 0.07 }, 'punch'),
  // выстрел: sfx.shot() — пистолет, sfx.shot(far) — как раньше, sfx.shot('rifle'|'shotgun'|'smg'|'pistol'|'ak'…, far)
  shot: (kind = 'pistol', far = false, at = null) => {
    if (typeof kind !== 'string') { far = !!kind; kind = 'pistol'; }
    if (SA.gun(kind, far, at)) return;
    const k = SHOT_KIND[String(kind).toLowerCase()] || 'pistol';
    const name = has('shot_' + k) ? 'shot_' + k : 'shot_pistol';
    const loud = { pistol: 0.85, smg: 0.75, rifle: 0.9, shotgun: 1 }[k] || 0.85;
    const src = play(name, far ? { gain: 0.3 * loud, wet: 0.6, lowpass: 1800, pitch: 0.06 } : { gain: loud, wet: 0.35, pitch: 0.05 });
    if (!src) { stats.synth.shot = (stats.synth.shot || 0) + 1; return synth.shot(far); }
    if (!far && k !== 'shotgun') play('shell', { gain: 0.16, wet: 0.05, delay: 0.35 + Math.random() * 0.15, pan: Math.random() * 0.6 - 0.3 });
  },
  reload: () => SA.gplay('reload_a', { gain: 0.7 }) || either('reload', { gain: 0.6, wet: 0.05, pitch: 0.03 }, 'reload'),
  empty: () => either('empty', { gain: 0.55, wet: 0.05, pitch: 0.03 }, 'reload'),
  swing: () => SA.gplay('whoosh_0', { gain: 0.4 }) || either('swing', { gain: 0.35, wet: 0.05, pitch: 0.08 }, 'swing'),
  siren: (up, k = 1, at = null) => { if (SA.siren(k, at)) return; stats.synth.siren = (stats.synth.siren || 0) + 1; synth.siren(up, k); },
  wanted: () => { stats.synth.wanted = (stats.synth.wanted || 0) + 1; synth.wanted(); },
  eat: () => { stats.synth.eat = (stats.synth.eat || 0) + 1; synth.eat(); },
  // авария: удар металла (k — сила 0..1), при сильном — бьётся стекло
  crash: (k = 1, at = null) => {
    k = Math.max(0.15, Math.min(1, k));
    if (SA.gplay(k > 0.3 ? 'crash' : 'thud', { gain: 0.95 * Math.sqrt(k), at, range: 70 })) { if (k > 0.6) SA.gplay('glass', { gain: 0.5 * k, at, delay: 0.04 }); return; }
    if (!play('crash', { gain: 0.9 * k, wet: 0.2, pitch: 0.08 })) {
      stats.synth.crash = (stats.synth.crash || 0) + 1;
      synth.hit();
      if (k > 0.6) {
        noise({ dur: 0.42, gain: 0.2 * k, type: 'highpass', freq: 3600, freq2: 900, wet: 0.22 });
        bell(2100 + Math.random() * 500, { gain: 0.055 * k, d: 0.32, wet: 0.2, ratios: [1, 2.7, 4.2] });
      }
      return;
    }
    if (k > 0.6) play('glass', { gain: 0.45 * k, wet: 0.2, delay: 0.03 });
  },
  glass: () => SA.gplay('glass', { gain: 0.6 }) || either('glass', { gain: 0.5, wet: 0.2, pitch: 0.06 }, 'glass'),
  explode: (at = null) => { if (SA.gplay('explode', { gain: 1.1, at, range: 260, wet: 0.3 })) { SA.gplay('explode_far', { gain: 0.6, at, range: 400, delay: 0.12, wet: 0.4 }); return; } synth.explode(); },
  splash: (at = null) => SA.gplay('splash', { gain: 0.8, at }),
  ricochet: (at = null) => SA.gplay('ricochet', { gain: 0.4, at, range: 40 }),
  pain: (p) => SA.pain(p),
  sound: SA.gplay, hold: SA.hold,
  tire: () => synth.tire(),
  // визг шин (синтез: узкополосный шум с плавающей частотой)
  skid: (k = 1) => noise({ dur: 0.5, gain: 0.12 * k, type: 'bandpass', freq: 1700, freq2: 1300, q: 9, a: 0.05, wet: 0.15 }),
  // шаг (run — бег), чередование левая/правая
  step: (run = false, ground = 'hard') => {
    stepAlt2 = !stepAlt2;
    if (SA.gplay('step_' + ground, { gain: run ? 0.6 : 0.38, wet: 0.03, pan: stepAlt2 ? -0.12 : 0.12 })) return;
    if (!play(run ? 'step_run' : 'step_walk', { gain: run ? 0.42 : 0.3, wet: 0.04, pitch: 0.07, pan: stepAlt2 ? -0.12 : 0.12 })) { stats.synth.step = (stats.synth.step || 0) + 1; synth.step(run); }
  },
};

// ---------- двигатель: две записанные петли (холостые / высокие обороты) ----------
// Кроссфейд по оборотам (равномощный) + playbackRate. Обороты считаются по скорости и «передаче».
export function engineSound(on, speed = 0, v = null) {
  if (!ctx) return;
  if (SA.playerEngine(on, v)) on = false; // мотор GTA вместо прежнего
  else if (on && !v) return;
  const ready = has('engine_idle') && has('engine_high');
  if (on && engine && engine.synth && ready) { synthEngine(false); }   // сэмплы догрузились — меняем синтез на запись
  if (on && !engine) {
    if (!ready) { stats.synth.engine = (stats.synth.engine || 0) + 1; return synthEngine(true, speed); }
    const t = now();
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    lp.connect(g); out(g, 0.05);
    const mk = (name) => {
      const src = ctx.createBufferSource(); src.buffer = buffers[name][0]; src.loop = true;
      const sg = ctx.createGain(); sg.gain.value = 0;
      src.connect(sg).connect(lp);
      src.start(t, Math.random() * src.buffer.duration * 0.9);
      return { src, g: sg };
    };
    const idle = mk('engine_idle'), high = mk('engine_high');
    // стартер: запись запуска, петля подхватывает через ~0.9 с
    const st = play('car_start', { gain: 0.7, wet: 0.05, pitch: 0.02 });
    g.gain.setValueAtTime(0, t + (st ? 0.8 : 0));
    g.gain.linearRampToValueAtTime(0.5, t + (st ? 1.7 : 0.25));
    engine = { idle, high, lp, g, t0: t + (st ? 1.7 : 0.25) };
    stats.sample.engine = (stats.sample.engine || 0) + 1;
  }
  if (!on && engine) {
    if (engine.synth) return synthEngine(false);
    const e = engine; engine = null;
    e.g.gain.cancelScheduledValues(now());
    e.g.gain.setTargetAtTime(0, now(), 0.15);
    setTimeout(() => { try { e.idle.src.stop(); e.high.src.stop(); } catch {} try { e.g.disconnect(); } catch {} }, 900);
    return;
  }
  if (!engine) return;
  if (engine.synth) return synthEngine(true, speed);
  const s = Math.abs(speed);
  const gear = Math.min(4, Math.floor(s / 10));
  // 0 — холостые, 1 — отсечка; внутри передачи обороты растут, на переключении проседают
  const n = Math.max(0, Math.min(1, ((s - gear * 10) / 10) * 0.75 + gear * 0.06 + (s > 0.5 ? 0.05 : 0)));
  const t = now();
  const a = Math.cos(n * Math.PI / 2), b = Math.sin(n * Math.PI / 2);
  engine.idle.g.gain.setTargetAtTime(a, t, 0.08);
  engine.high.g.gain.setTargetAtTime(b * 0.9, t, 0.08);
  engine.idle.src.playbackRate.setTargetAtTime(0.92 + n * 0.75, t, 0.06);
  engine.high.src.playbackRate.setTargetAtTime(0.78 + n * 0.5, t, 0.06);
  engine.lp.frequency.setTargetAtTime(1500 + n * 4000, t, 0.1);
  if (t > engine.t0) engine.g.gain.setTargetAtTime(0.42 + Math.min(0.2, s / 160), t, 0.12);
}

// ---------- шум города: записи улицы (день) и сверчков (ночь) ----------
export function ambience(on, opts = {}) {
  if (!ctx) return;
  const { night = false, inCar = false } = opts;
  const ready = has('amb_city') && has('amb_night');
  if (on && amb && amb.synth && ready) synthAmbience(false);           // записи догрузились — меняем
  if (on && !amb) {
    if (!ready) { stats.synth.ambience = (stats.synth.ambience || 0) + 1; return synthAmbience(true, opts); }
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 12000;
    const g = ctx.createGain(); g.gain.value = 0;
    lp.connect(g); out(g, 0.08);
    const mk = (name) => {
      const src = ctx.createBufferSource(); src.buffer = buffers[name][0]; src.loop = true;
      const sg = ctx.createGain(); sg.gain.value = 0;
      src.connect(sg).connect(lp);
      src.start(now(), Math.random() * src.buffer.duration);
      return { src, g: sg };
    };
    amb = { city: mk('amb_city'), night: mk('amb_night'), lp, g };
    stats.sample.ambience = (stats.sample.ambience || 0) + 1;
  }
  if (!on && amb) {
    if (amb.synth) return synthAmbience(false);
    const a = amb; amb = null;
    a.g.gain.setTargetAtTime(0, now(), 0.3);
    setTimeout(() => { try { a.city.src.stop(); a.night.src.stop(); } catch {} try { a.g.disconnect(); } catch {} }, 1500);
    return;
  }
  if (!amb) return;
  if (amb.synth) return synthAmbience(true, opts);
  const t = now();
  amb.city.g.gain.setTargetAtTime(night ? 0.3 : 1, t, 1.5);
  amb.night.g.gain.setTargetAtTime(night ? 0.75 : 0, t, 1.5);
  amb.lp.frequency.setTargetAtTime(inCar ? 700 : 12000, t, 0.3);
  amb.g.gain.setTargetAtTime(inCar ? 0.16 : 0.32, t, 0.5);
}

// ---------- музыка меню: записанный трек по кругу ----------
// нота колокольчика: мелодия у новогодней ёлки
export const bellNote = (freq, o) => { if (ctx) bell(freq, { d: 1.4, wet: 0.5, ratios: [1, 2, 3.01], ...o }); };

export function menuMusic(on) {
  wantMusic = on;
  if (!ctx) return;
  if (on && !music) {
    if (!has('music_menu')) {
      // ждём загрузку (onLoaded запустит); синтез — только если записи недоступны
      if (loadState === 'off' || failed.has('music_menu')) synthMusic(true);
      return;
    }
    const g = ctx.createGain(); g.gain.value = 0;
    g.gain.setTargetAtTime(0.5, now(), 1.2);
    out(g, 0.04);
    const src = ctx.createBufferSource(); src.buffer = buffers.music_menu[0]; src.loop = true;
    src.connect(g); src.start();
    music = { g, src };
    stats.sample.music = (stats.sample.music || 0) + 1;
    return;
  }
  if (!on && music) synthMusic(false);  // общий путь остановки (затухание + stop)
}

// Для отладки/тестов: что загружено и что играло
export const audioDebug = {
  get state() { return loadState; },
  get loaded() { return Object.fromEntries(Object.entries(buffers).map(([k, l]) => [k, l.map((b) => +b.duration.toFixed(3))])); },
  get failed() { return [...failed]; },
  stats,
};
if (typeof window !== 'undefined') window.__vxAudio = audioDebug;
