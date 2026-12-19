// Синтезированные звуки (WebAudio), без внешних файлов.
let ctx = null;
let master = null;
let engine = null;
let volume = 0.7;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.destination);
}

export function setVolume(v) {
  volume = v;
  if (master) master.gain.value = v;
}

function tone(freq, dur, type = 'sine', gain = 0.2, slide = 0, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.linearRampToValueAtTime(freq + slide, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, gain = 0.3, freq = 800) {
  if (!ctx) return;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master);
  src.start();
}

export const sfx = {
  click: () => tone(900, 0.06, 'square', 0.06),
  open: () => { tone(500, 0.08, 'sine', 0.12); tone(750, 0.1, 'sine', 0.1, 0, 0.06); },
  error: () => { tone(220, 0.15, 'square', 0.1); tone(160, 0.2, 'square', 0.1, 0, 0.12); },
  money: () => { tone(1200, 0.08, 'triangle', 0.15); tone(1600, 0.15, 'triangle', 0.15, 0, 0.08); },
  msg: () => tone(1000, 0.05, 'sine', 0.05),
  levelup: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.2, 'triangle', 0.15, 0, i * 0.1)),
  checkpoint: () => { tone(880, 0.1, 'sine', 0.15); tone(1320, 0.18, 'sine', 0.15, 0, 0.1); },
  door: () => { tone(300, 0.08, 'square', 0.08, -100); tone(200, 0.1, 'square', 0.08, 0, 0.1); },
  hit: () => noise(0.25, 0.4, 600),
  mine: () => { noise(0.12, 0.35, 2500); tone(180, 0.1, 'square', 0.08); },
  horn: () => { tone(400, 0.35, 'sawtooth', 0.08); tone(500, 0.35, 'sawtooth', 0.06); },
  lock: () => { tone(1400, 0.05, 'square', 0.08); tone(1400, 0.05, 'square', 0.08, 0, 0.1); },
  punch: () => { noise(0.12, 0.5, 400); tone(90, 0.12, 'sine', 0.25, -40); },
  swing: () => noise(0.1, 0.12, 3000),
  siren: (up, k = 1) => tone(up ? 650 : 950, 0.48, 'square', 0.035 * k, up ? 300 : -300),
  wanted: () => [880, 660, 880, 660].forEach((f, i) => tone(f, 0.12, 'square', 0.08, 0, i * 0.13)),
  eat: () => { noise(0.08, 0.2, 1500); setTimeout(() => noise(0.08, 0.2, 1500), 150); },
};

// Звук двигателя: непрерывный осциллятор, частота от скорости.
export function engineSound(on, speed = 0) {
  if (!ctx) return;
  if (on && !engine) {
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    o.type = 'sawtooth';
    o2.type = 'square';
    f.type = 'lowpass';
    f.frequency.value = 400;
    g.gain.value = 0;
    o.connect(f); o2.connect(f); f.connect(g).connect(master);
    o.start(); o2.start();
    engine = { o, o2, g };
  }
  if (!on && engine) {
    engine.g.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    const e = engine;
    setTimeout(() => { e.o.stop(); e.o2.stop(); }, 400);
    engine = null;
    return;
  }
  if (engine) {
    const s = Math.abs(speed);
    const gear = Math.min(4, Math.floor(s / 9));
    const rpm = 40 + (s - gear * 9) * 6 + gear * 8;
    engine.o.frequency.setTargetAtTime(rpm, ctx.currentTime, 0.05);
    engine.o2.frequency.setTargetAtTime(rpm * 0.5, ctx.currentTime, 0.05);
    engine.g.gain.setTargetAtTime(0.05 + Math.min(0.06, s / 400), ctx.currentTime, 0.1);
  }
}
