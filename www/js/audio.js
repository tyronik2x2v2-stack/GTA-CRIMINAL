// Звуковой движок Vexorium: синтез в реальном времени (WebAudio), без внешних файлов.
// Шина: звуки → (сухой + отправка в реверб) → компрессор → громкость → динамики.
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
  if (wantMusic) menuMusic(true);
}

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

export const sfx = {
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
};
let stepAlt = false;

// ---------- двигатель ----------
// Пила + саб-синус + шум «выхлопа» через перегруз и фильтр, обороты зависят от скорости и передачи.
function shaper() {
  const ws = ctx.createWaveShaper();
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * 2.5); }
  ws.curve = c;
  return ws;
}
export function engineSound(on, speed = 0) {
  if (!ctx) return;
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
    engine = { o, o2, o3, nz, f, g };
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

// ---------- шум города ----------
// Далёкий гул улиц + ветер; днём иногда птицы, ночью сверчки.
let amb = null, ambT = 0;
export function ambience(on, { night = false, dt = 0, inCar = false } = {}) {
  if (!ctx) return;
  if (on && !amb) {
    const src = ctx.createBufferSource(); src.buffer = BROWN; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f).connect(g); out(g, 0.2);
    src.start();
    amb = { src, g };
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

// ---------- музыка меню ----------
// Медленный синт-пэд и бас по кругу аккордов (Am – F – C – G) с тихим арпеджио.
let wantMusic = false, music = null;
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export function menuMusic(on) {
  wantMusic = on;
  if (!ctx) return;
  if (on && !music) {
    const g = ctx.createGain(); g.gain.value = 0;
    g.gain.setTargetAtTime(0.55, now(), 1.5);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    g.connect(lp); out(lp, 0.5);
    music = { g, step: 0, next: now() + 0.1, timer: null };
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
    clearTimeout(m.timer);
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
