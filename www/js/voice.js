// Голосовой чат: держать кнопку с микрофоном (на ПК — Tab) и говорить, слышат те, кто рядом. Одно нажатие на кнопку оставляет микрофон включённым.
// Звук идёт через игровой сервер (server/voice.js), сжатие — adpcm.js. Микрофон открывается только на время разговора.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp } from './state.js';
import { notify, confirmBox } from './ui.js';
import { audioCtx } from './audio.js';
import { input } from './input.js';
import { encode, decode, up, Down, RATE, SAMPLES } from './adpcm.js';

const RANGE = [6, 22, 45], LAG = 0.12, MAX_LAG = 0.7, HOLD = 300, IDLE = 20, KEY = 'vx-voice-mute', PRESS = 'Tab';
const ICON = '<svg viewBox="0 0 24 24"><path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/></svg>', $ = (id) => document.getElementById(id);
const iphone = () => !!window.webkit?.messageHandlers?.vx;
let tex = null; const badge = () => { if (tex) return tex; const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = 'rgba(24,120,60,.95)'; x.beginPath(); x.arc(32, 32, 29, 0, 7); x.fill(); x.strokeStyle = x.fillStyle = '#fff'; x.lineWidth = 4; x.lineCap = 'round'; x.beginPath(); x.roundRect?.(25, 13, 14, 24, 7); x.fill(); x.beginPath(); x.arc(32, 31, 14, 0.15, Math.PI - 0.15); x.moveTo(32, 45); x.lineTo(32, 52); x.moveTo(25, 52); x.lineTo(39, 52); x.stroke(); tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex; };

class Voice {
  on = false; who = new Map(); held = false; open = false; mic = null; seq = 0; st = { p: 0, i: 0 }; loud = 0; quiet = 9; t = 0;
  constructor() { try { this.off = new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { this.off = new Set(); } }
  get enabled() { return G.settings?.voice !== false; }
  get ready() { return this.on && !!G.net?.connected && this.enabled; }
  // welcome.vox — сервер умеет передавать голос
  set(on) { this.on = !!on; this.stop(true); this.apply(); }
  apply() { if (this.on && G.net?.connected) G.net.send({ t: 'vox', on: this.enabled ? 1 : 0 }); if (this.out) this.out.gain.value = G.settings.voiceVolume ?? 1; if (!this.enabled) { this.stop(true); for (const id of [...this.who.keys()]) this.drop(id); } $('btn-mic')?.classList.toggle('hidden', !this.enabled); }

  init() {
    const b = $('btn-mic'); if (!b) return; let id = null; const down = (e) => { if (id !== null) return; id = e.pointerId; e.preventDefault(); e.stopPropagation(); try { b.setPointerCapture(id); } catch {} this.downAt = performance.now(); this.was = this.open; this.press(); };
    const upp = (e) => { if (e.pointerId !== id) return; id = null; const tap = e.type === 'pointerup' && performance.now() - this.downAt < HOLD; this.held = false; if (!tap) this.open = false; else if (this.mic) this.latch(!this.was); else this.later = this.opening; this.paint(); };
    b.addEventListener('pointerdown', down); b.addEventListener('pointerup', upp); b.addEventListener('pointercancel', upp); b.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => { if (e.code !== PRESS || e.altKey || e.ctrlKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || !input.enabled) return; e.preventDefault(); if (!e.repeat) this.press(); });
    addEventListener('keyup', (e) => { if (e.code === PRESS) { this.held = false; this.paint(); } }); addEventListener('blur', () => { this.held = false; this.paint(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) this.stop(true); });
    this.list = document.createElement('div'); this.list.id = 'voice-list'; $('game').append(this.list); this.apply();
  }
  // без рук: микрофон остаётся включённым до следующего нажатия
  latch(on) { this.open = on; this.quiet = 99; if (on) notify('Микрофон включён: говорите, вас слышат рядом. Нажмите ещё раз, чтобы выключить', 'ok', 3600); }
  press() {
    if (!this.on || !G.net?.connected) { notify(G.net?.isServer ? 'На этом сервере голоса ещё нет: он не обновлён' : 'Голосовой чат работает только на сервере', 'err', 3500); return; } if (!this.enabled) { notify('Голосовой чат выключен в настройках', 'err'); return; }
    this.held = true; this.paint(); if (!this.mic) this.openMic();
  }

  // ---------- микрофон ----------
  async openMic() {
    if (this.opening) return; this.opening = true; let s = null;
    try {
      if (iphone() && !window.vxMic) throw new Error('shell'); if (!navigator.mediaDevices?.getUserMedia) throw new Error('none'); const t0 = performance.now();
      s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); if (!this.ready) { s.getTracks().forEach((t) => t.stop()); return; }
      const c = audioCtx(); if (!c) throw new Error('none'); if (c.state === 'suspended') await c.resume(); const src = c.createMediaStreamSource(s), lo = c.createBiquadFilter(), hi = c.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 7000; hi.type = 'highpass'; hi.frequency.value = 90; src.connect(hi).connect(lo); let node;
      try { await c.audioWorklet.addModule((this.url ||= URL.createObjectURL(new Blob([`const Down = ${Down.toString()}; try { registerProcessor('vx-mic', class extends AudioWorkletProcessor { constructor() { super(); this.d = new Down(sampleRate, (b) => this.port.postMessage(b, [b.buffer])); } process(i) { if (i[0]?.[0]) this.d.push(i[0][0]); return true; } }); } catch {}`], { type: 'text/javascript' })))); node = new AudioWorkletNode(c, 'vx-mic', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' }); node.port.onmessage = (e) => this.frame(e.data); }
      catch { const d = new Down(c.sampleRate, (b) => this.frame(b)); node = c.createScriptProcessor(2048, 1, 1); node.onaudioprocess = (e) => d.push(new Float32Array(e.inputBuffer.getChannelData(0))); }
      const mute = c.createGain(); mute.gain.value = 0; lo.connect(node).connect(mute).connect(c.destination); this.mic = { s, src, node, mute }; this.used = performance.now(); s.getAudioTracks()[0]?.addEventListener('ended', () => this.stop(true));
      if (this.later && performance.now() - t0 < 1200) this.latch(true); else if (performance.now() - t0 > 1200 && !this.held) notify('Микрофон готов. Держите кнопку и говорите, одно нажатие — говорить без рук', 'ok', 4500);
    } catch (e) {
      s?.getTracks().forEach((t) => t.stop()); this.held = this.open = false; const n = e?.name || ''; console.warn('[голос]', n, e?.message);
      notify(e?.message === 'shell' ? 'Слышать других можно уже сейчас. Чтобы говорить на iPhone, установите свежий файл игры Vexorium.ipa' : n === 'NotAllowedError' || n === 'SecurityError' ? 'Нет доступа к микрофону. Разрешите его для Vexorium в настройках устройства' : n === 'NotFoundError' ? 'Микрофон не найден' : n === 'NotReadableError' ? 'Микрофон занят другой программой' : 'Не удалось включить микрофон', 'err', 5500);
    } finally { this.opening = this.later = false; this.paint(); }
  }
  // конец разговора; hard — закрыть и сам микрофон
  stop(hard) { this.held = this.open = false; if (hard && this.mic) { const m = this.mic; this.mic = null; m.s.getTracks().forEach((t) => t.stop()); m.node.port?.close?.(); m.node.onaudioprocess = null; for (const n of [m.src, m.node, m.mute]) try { n.disconnect(); } catch {} } this.paint(); }
  frame(pcm) {
    let e = 0; for (let i = 0; i < SAMPLES; i++) e += pcm[i] * pcm[i]; this.loud = Math.sqrt(e / SAMPLES); const open = this.open && !this.held; this.quiet = this.loud > 0.008 ? 0 : this.quiet + 1;
    const say = this.ready && (this.held || (open && this.quiet < 12)); if (!say && !this.sent) return; if (!say || !this.sent) for (let i = 0; i < SAMPLES; i++) pcm[i] *= say ? Math.min(1, i / 120) : Math.max(0, 1 - i / 300); // начало и конец без щелчка
    if (!this.sent) this.st = { p: 0, i: 0 }; this.sent = say; const ws = G.net?.ws; if (ws?.readyState === 1 && ws.bufferedAmount < 24000) ws.send(encode(pcm, this.st, clamp(Number(G.settings.voiceRange ?? 1), 0, 2), this.seq++)); this.used = performance.now(); this.me = this.used + 350;
  }

  // ---------- чужие голоса ----------
  onFrame(data) {
    if (!this.ready) return; const f = decode(data), r = f && G.remotes.get(f.id); if (!r || this.off.has(r.name)) return; const c = audioCtx(); if (!c || c.state !== 'running') return;
    if (!this.out) { this.out = c.createGain(); this.out.gain.value = G.settings.voiceVolume ?? 1; const k = c.createDynamicsCompressor(); k.threshold.value = -20; k.ratio.value = 5; this.out.connect(k).connect(c.destination); }
    let w = this.who.get(f.id); if (!w) { const lo = c.createBiquadFilter(), g = c.createGain(), pan = c.createStereoPanner?.() || c.createGain(); lo.type = 'lowpass'; lo.frequency.value = 7200; g.gain.value = 0; lo.connect(g).connect(pan).connect(this.out); this.who.set(f.id, (w = { id: f.id, lo, g, pan, at: 0, last: 0 })); }
    w.mode = f.mode; w.till = performance.now() + 450; const now = c.currentTime; if (w.at > now + MAX_LAG) return; const fresh = w.at < now + 0.01; if (fresh) { w.at = now + LAG; w.last = 0; }
    const o = up(f.pcm, w.last, c.sampleRate); w.last = f.pcm[SAMPLES - 1]; if (fresh) for (let i = 0; i < 200; i++) o[i] *= i / 200; const b = c.createBuffer(1, o.length, c.sampleRate); b.copyToChannel(o, 0); const s = c.createBufferSource(); s.buffer = b; s.connect(w.lo); s.start(w.at); w.at += o.length / c.sampleRate; if (fresh || !w.name) { w.name = r.name; this.place(w, r, 0.001); this.show(); }
  }
  // громкость по расстоянию и сторона относительно камеры
  place(w, r, k = 0.07) {
    const c = audioCtx(), P = G.player, dx = r.x - P.x, dz = r.z - P.z, d = Math.hypot(dx, dz), max = RANGE[w.mode] || 22, v = d >= max ? 0 : (1 - d / max) ** 1.3 * (w.mode === 2 ? 1.25 : w.mode === 0 ? 0.8 : 1); w.g.gain.setTargetAtTime(v, c.currentTime, k); if (w.pan.pan) w.pan.pan.setTargetAtTime(d < 1 ? 0 : clamp((dx * Math.cos(P.camYaw) - dz * Math.sin(P.camYaw)) / d, -1, 1) * 0.65, c.currentTime, k);
  }
  drop(id) { const w = this.who.get(id); if (!w) return; this.who.delete(id); w.spr?.removeFromParent(); w.spr?.material.dispose(); setTimeout(() => { try { w.lo.disconnect(); w.pan.disconnect(); } catch {} }, 900); this.show(); }
  update(dt) {
    this.t += dt; const real = performance.now(), me = (this.me || 0) > real; // время настоящее: при низком FPS dt урезан if (me !== this.meOn) { this.meOn = me; this.paint(); }
    if (this.mic && !this.held && !this.open) { if (real - this.used > IDLE * 1000) this.stop(true); }
    for (const [id, w] of this.who) { const r = G.remotes.get(id); if (!r || real - w.till > 4000) { this.drop(id); continue; } this.place(w, r); const on = w.till > real; if (on !== w.on) { w.on = on; this.show(); } if (on) { w.spr ||= new THREE.Sprite(new THREE.SpriteMaterial({ map: badge(), transparent: true, depthTest: false })); if (w.spr.parent !== r.group) { r.group.add(w.spr); w.spr.scale.setScalar(0.27); w.spr.renderOrder = 11; } w.spr.position.set(0, (r.tag?.position.y || 2.15) + 0.42 + Math.sin(this.t * 9) * 0.02, 0); } if (w.spr) w.spr.visible = on; }
  }
  mute(name) { if (this.off.has(name)) this.off.delete(name); else { this.off.add(name); for (const [id, w] of this.who) if (w.name === name) this.drop(id); } try { localStorage.setItem(KEY, JSON.stringify([...this.off].slice(-200))); } catch {} notify(this.off.has(name) ? `Вы больше не слышите ${name}. Вернуть: /vmute и ID` : `Голос ${name} снова слышно`, 'ok', 4000); }
  command(a) { const q = String(a || '').trim(), r = G.remotes.get(Number(q)) || [...G.remotes.values()].find((x) => x.name.toLowerCase() === q.toLowerCase()); if (r) this.mute(r.name); else notify('Напишите /vmute и ID игрока', 'info'); }

  // ---------- на экране ----------
  paint() { const b = $('btn-mic'); if (!b) return; b.classList.toggle('on', this.held || this.open); b.classList.toggle('say', !!this.meOn); }
  show() {
    if (!this.list) return; const l = [...this.who.values()].filter((w) => w.till > performance.now() && w.name), key = l.map((w) => w.id).join(); if (key === this.key) return; this.key = key; this.list.replaceChildren();
    for (const w of l.slice(0, 4)) { const b = document.createElement('button'); b.innerHTML = ICON + '<span></span>'; b.lastChild.textContent = `${w.name} [${w.id}]`; b.title = 'Не слышать этого игрока'; b.onclick = (e) => { e.stopPropagation(); const n = w.name; confirmBox('Голос', `Не слышать ${n}?`, 'Заглушить', 'Отмена').then((ok) => ok && !this.off.has(n) && this.mute(n)); }; this.list.append(b); }
  }
}
export const voice = (G.voice = new Voice());
