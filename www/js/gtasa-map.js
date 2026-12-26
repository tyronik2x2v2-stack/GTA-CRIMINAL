// Карта GTA San Andreas: потоковая загрузка ячеек из приватного пакета (tools/gtasa/build-package.mjs).
// Исходные ресурсы в репозиторий не входят. Без пакета игра работает на встроенном городе.
import * as THREE from '../lib/three.module.min.js';
import { Collision } from './gtasa-col.js';
import { Paths } from './gtasa-paths.js';
import { ZONE_NAMES } from './gtasa-names.js';
import { GameError, httpError, kindOf } from './errors.js';
import { compactDevice } from './textures.js';
import { Breakables } from './breakables.js';
import { SNOW, snowU, setSnow, roadMask } from './winter.js';
import { convert } from './etc.js';
import { Turns } from './turns.js';

const SCHEMA = 'vexorium.gtasa.map.v2';
const MAGIC = 0x8c1a; // TEXTURE_2D_ARRAY
// слоёв в каждом пуле: [64, 128, 256, 512] без альфы и с альфой
const LAYERS = {
  low: [[1400, 1100, 560, 48], [340, 480, 260, 16]],
  medium: [[1800, 1300, 720, 64], [420, 560, 340, 20]],
  high: [[2048, 1800, 1200, 128], [560, 800, 520, 40]],
};

// ---------- видеокарты ПК не понимают ETC: перевод в их формат идёт в рабочих потоках ----------
class TexWork {
  constructor() { this.jobs = new Map(); this.id = 0; this.list = []; const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1)); for (let i = 0; i < n; i++) this.start(); }
  start() {
    try {
      const w = new Worker(new URL('./texworker.js', import.meta.url), { type: 'module' }); w.n = 0; this.list.push(w);
      w.onmessage = ({ data: d }) => {
        const j = this.jobs.get(d.id); if (!j) return; this.jobs.delete(d.id); w.n--;
        if (d.out) j.ok(d.out); else j.bad(d.status ? httpError(d.status, 'текстура') : Object.assign(new Error(d.message), { name: d.name || 'Error' }));
      };
      w.onerror = (e) => { // поток не запустился: переводим сами, как раньше
        e.preventDefault?.(); this.list = this.list.filter((q) => q !== w); w.terminate(); for (const [k, j] of this.jobs) if (j.w === w) { this.jobs.delete(k); this.here(j.q).then(j.ok, j.bad); }
      };
    } catch { /* без потоков */ }
  }
  run(q) {
    const w = this.list.reduce((a, b) => (!a || b.n < a.n ? b : a), null); if (!w) return this.here(q);
    return new Promise((ok, bad) => { const id = ++this.id; this.jobs.set(id, { ok, bad, w, q }); w.n++; w.postMessage({ id, ...q }); });
  }
  async here(q) { const r = await fetch(q.url); if (!r.ok) throw httpError(r.status, 'текстура'); return convert(new Uint8Array(await r.arrayBuffer()), q.size, q.levels, q.alpha, q.how); }
  dispose() { for (const w of this.list) w.terminate(); this.list = []; }
}

const lately = (k) => { try { return Date.now() - Number(localStorage.getItem(k) || 0) < 14 * 864e5; } catch { return false; } };
const noEtc = () => { try { localStorage.removeItem('vx_noetc'); return lately('vx_noetc2'); } catch { return false; } };
function glErrors(gl) { let first = 0; for (let i = 0, e; i < 16 && (e = gl.getError()); i++) if (!first || e === gl.OUT_OF_MEMORY) first = e; return first; }

// ---------- пулы текстур: один массив на размер, слои занимаются и освобождаются по мере движения ----------
class Textures {
  constructor(renderer, sizes, cls, base, quality, load = null) {
    this.texLoad = load ? (id) => load(`tex/${id >> 8}/${id}.bin`) : null;
    this.r = renderer; this.gl = renderer.getContext(); this.cls = cls; this.base = base; this.sizes = sizes;
    // на iPhone сжатые текстуры есть всегда, а контекст пропадает и просто при сворачивании — распаковка съела бы вчетверо больше памяти
    const ios = location.protocol === 'app:';
    this.etc = (ios || !noEtc()) && !!this.gl.getExtension('WEBGL_compressed_texture_etc');
    // ПК: тот же размер в видеопамяти, но в формате BC, который есть у всех его видеокарт
    this.bc = !this.etc && !ios && !lately('vx_nobc') && !!this.gl.getExtension('WEBGL_compressed_texture_s3tc'); if (!this.etc) this.work = new TexWork();
    if (!this.etc && !this.bc && (ios || compactDevice())) quality = 'low'; // распакованные текстуры занимают вчетверо больше
    // Если видеодрайвер упал на сжатых текстурах, в следующий раз распаковываем их сами. Но контекст пропадает и просто
    // при сворачивании игры, поэтому считается только сбой сразу после создания текстур на открытом экране.
    const born = performance.now();
    renderer.domElement.addEventListener('webglcontextlost', () => { if ((this.etc || this.bc) && !ios && !document.hidden && performance.now() - born < 20000) localStorage.setItem(this.etc ? 'vx_noetc2' : 'vx_nobc', String(Date.now())); });
    this.slots = new Map(); this.pools = []; this.over = 0; this.turns = new Turns(); // чтение и запись текстур — понемногу
    const maxL = this.gl.getParameter(this.gl.MAX_ARRAY_TEXTURE_LAYERS), L = LAYERS[quality] || LAYERS.medium;
    for (let c = 0; c < 8; c++) this.pools.push(this.makePool(sizes[c & 3], c > 3, Math.min(maxL, L[c >> 2][c & 3])));
  }
  makePool(size, alpha, layers) {
    const gl = this.gl, levels = Math.log2(size) - 1;
    const fmt = this.etc ? (alpha ? 0x9278 : 0x9274) : this.bc ? (alpha ? 0x83F3 : 0x83F0) : alpha ? gl.RGBA8 : gl.RGB565;
    let tex = null; glErrors(gl);
    // видеопамяти не дали — берём пул меньше: дальние дома останутся без текстур, но игра работает
    for (;; layers = Math.floor(layers * 0.6)) {
      tex = gl.createTexture(); this.r.state.activeTexture(gl.TEXTURE0); this.r.state.bindTexture(MAGIC, tex);
      gl.texStorage3D(MAGIC, levels, fmt, size, size, layers);
      const e = glErrors(gl); if (!e) break;
      this.r.state.unbindTexture(); gl.deleteTexture(tex); this.cut = (this.cut || 0) + 1;
      if (e !== gl.OUT_OF_MEMORY || layers < 12) throw new GameError(gl.isContextLost() || e === gl.OUT_OF_MEMORY ? 'video' : 'other', 'текстуры карты ' + size + ', WebGL ' + e);
      console.warn('[GTA SA] видеопамяти мало: пул', size, layers);
    }
    gl.texParameteri(MAGIC, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(MAGIC, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(MAGIC, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(MAGIC, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const t = new THREE.DataArrayTexture(null, 1, 1, 1), p = this.r.properties.get(t); p.__webglTexture = tex; p.__webglInit = true; // готовая GL-текстура внутри three
    return { t, tex, size, alpha, levels, fmt, free: Array.from({ length: layers - 1 }, (_, i) => layers - 1 - i), layers };
  }
  // чёткость наклонных поверхностей вдали: на слабом устройстве она занимает заметную часть кадра
  smooth(k) {
    const gl = this.gl, an = gl.getExtension('EXT_texture_filter_anisotropic'), st = this.r.state; if (!an || this.an === k) return; this.an = k;
    for (const p of this.pools) { st.activeTexture(gl.TEXTURE0); st.bindTexture(MAGIC, p.tex); gl.texParameterf(MAGIC, an.TEXTURE_MAX_ANISOTROPY_EXT, k); }
  }
  acquire(id) {
    let s = this.slots.get(id);
    if (s) { s.refs++; return s; }
    const P = this.pools[this.cls[id]];
    if (!P.free.length) { // вытесняем самую давнюю из неиспользуемых
      let old = null, ok = -1; for (const [k, q] of this.slots) if (!q.refs && q.done && q.P === P && (!old || q.t < old.t)) { old = q; ok = k; } // недочитанную не трогаем: её запись попала бы в чужой слой
      if (old) { this.slots.delete(ok); P.free.push(old.layer); }
    }
    s = { id, P, refs: 1, layer: 0, t: 0, ready: null, done: false };
    if (P.free.length) {
      s.layer = P.free.pop();
      // не прочиталась — слот освобождается, и при повторе ячейки текстура читается заново
      s.ready = this.load(id, s).then(() => { s.done = true; }, (e) => { this.slots.delete(id); P.free.push(s.layer); s.dead = true; throw e; });
    } else { this.over++; s.ready = Promise.resolve(); s.none = true; }
    this.slots.set(id, s); return s;
  }
  release(s) { if (s.dead) return; if (--s.refs <= 0) { s.refs = 0; s.t = performance.now(); if (s.none) this.slots.delete(s.id); } }
  dispose() { this.work?.dispose(); for (const p of this.pools) { this.gl.deleteTexture(p.tex); p.t.dispose(); } this.pools = []; this.slots.clear(); }
  async load(id, s) {
    const url = `${this.base}tex/${id >> 8}/${id}.bin`, { P } = s; let b;
    if (this.texLoad) b = convert(new Uint8Array(await this.turns.run(() => this.texLoad(id))), P.size, P.levels, P.alpha, this.bc ? 'bc' : 'raw');
    else if (this.work) b = await this.turns.run(() => this.work.run({ url: new URL(url, document.baseURI).href, size: P.size, levels: P.levels, alpha: P.alpha, how: this.bc ? 'bc' : 'raw' }));
    else { const r = await this.turns.run(() => fetch(url)); if (!r.ok) throw httpError(r.status, 'текстура ' + id); b = new Uint8Array(await r.arrayBuffer()); }
    await this.turns.run(() => this.write(s, b));
  }
  write(s, b) {
    const { P } = s, gl = this.gl, st = this.r.state; if (!this.pools.length) return;
    st.activeTexture(gl.TEXTURE0); st.bindTexture(MAGIC, P.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(0x9243, 0);
    let o = 0;
    for (let l = 0, n = P.size; l < P.levels; l++, n >>= 1) {
      const raw = !this.etc && !this.bc, len = raw ? n * n * (P.alpha ? 4 : 2) : (n >> 2) * (n >> 2) * (P.alpha ? 16 : 8);
      if (!raw) gl.compressedTexSubImage3D(MAGIC, l, 0, 0, s.layer, n, n, 1, P.fmt, b, o, len);
      else if (P.alpha) gl.texSubImage3D(MAGIC, l, 0, 0, s.layer, n, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, b, o);
      else gl.texSubImage3D(MAGIC, l, 0, 0, s.layer, n, n, 1, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, new Uint16Array(b.buffer, o, n * n));
      o += len;
    }
  }
}

const VS = `
attribute float aL; attribute vec2 aU; attribute vec2 aC;
uniform float uNight; varying vec3 vC; varying vec4 vT; varying vec3 vP; varying float vO;
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
vec3 u565(float v){ float r=floor(v/2048.); v-=r*2048.; float g=floor(v/32.); return vec3(r/31.,g/63.,(v-g*32.)/31.); }
void main(){
  float a=floor(aL/4096.);
  vT=vec4((aU-32768.)/1024., aL-a*4096., a/15.);
  vec3 day=u565(aC.x); vC=mix(day,u565(aC.y),uNight); vO=smoothstep(.03,.2,dot(day,vec3(.33))); // vO — под открытым небом: под мостами и навесами запечённый свет тёмный
  vec4 mvPosition=modelViewMatrix*vec4(position,1.);
  vP=(modelMatrix*vec4(position,1.)).xyz-cameraPosition;
  gl_Position=projectionMatrix*mvPosition;
  vec4 worldPosition=modelMatrix*vec4(position,1.); vec3 transformedNormal=normalize(viewMatrix[1].xyz);
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;
export const UNPOST = `vec3 unPost(vec3 c){
  c=clamp(c,0.,.96); c=mix(pow(c*.9478672986+.0521327014,vec3(2.4)),c*.0773993808,vec3(lessThanEqual(c,vec3(.04045))));
  const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777), B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
  c=clamp(inverse(B)*c,0.,.98); vec3 a=1.-.983729*c, b=.0245786-.432951*c, d=-(.000090537+.238081*c);
  c=(-b+sqrt(max(b*b-4.*a*d,0.)))/(2.*a); return max(inverse(A)*c,0.)*.6/uPost;
}`;
const FS = `
uniform sampler2DArray uT; uniform vec3 uTint,uAmb,uSun,uDir; uniform float uPost,uFade; varying vec3 vC; varying vec4 vT; varying vec3 vP; varying float vO;
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
// обратное к sRGB + ACES из OutputPass: цвет карты уже экранный, постобработка не должна менять его второй раз
${UNPOST}
${SNOW}
void main(){
  vec4 t=texture(uT,vec3(vT.xy,floor(vT.z+.5)));
  #if KIND==1
    if(t.a<.42) discard;
  #endif
  #if KIND==2
    float al=t.a*vT.w*uFade; if(al<.02) discard;
  #else
    float al=1.;
  #endif
  // как в оригинале: запечённый свет вершин + общий свет, перемножение без линеаризации; солнце добавляет объём
  vec3 N=normalize(cross(dFdx(vP),dFdy(vP)));
  vec3 L=vC*uTint+uAmb+uSun*max(0.,dot(N,uDir));
  L*=mix(.55,1.,getShadowMask()); // тени людей и машин
  vec4 sn=snowOf(t.rgb,N,vP+cameraPosition,length(vP),vO);
  #if KIND==2
    al*=1.-sn.a*.7; // тени и пятна, нарисованные на земле, под снегом почти не видны
  #endif
  gl_FragColor=vec4(mix(t.rgb*min(L,vec3(1.15)),sn.rgb*min(mix(L,vec3(dot(L,vec3(.34))),.55),vec3(1.04)),sn.a),al);
  #include <fog_fragment>
  if(uPost>0.) gl_FragColor.rgb=unPost(gl_FragColor.rgb);
}`;

export class GtaMap {
  static async open(renderer, scene, quality, base = './assets/gtasa/', load = null) {
    // null — карты нет (не скачана); установленная, но не открывшаяся карта — ошибка с настоящей причиной
    // load(name) — байты пакета из хранилища (карта «Русской зимы» живёт в скачанных паках, не в папке)
    let m;
    if (load) { try { m = JSON.parse(new TextDecoder().decode(await load('manifest.json'))); } catch { return null; } }
    else {
      const r = await fetch(base + 'manifest.json', { cache: 'no-store' }); if (r.status === 404 || r.ok && /html/.test(r.headers.get('content-type') || '')) return null;
      if (!r.ok) throw httpError(r.status, 'карта');
      try { m = await r.json(); } catch { throw new GameError('data', 'manifest.json карты повреждён'); }
    }
    if (m.schema !== SCHEMA || m.ready !== true) { console.warn('[GTA SA] пакет карты другого формата:', m.schema); return null; }
    const [pb, breaks] = await Promise.all([load ? load('paths.bin') : (async () => { const p = await fetch(base + 'paths.bin'); if (!p.ok) throw httpError(p.status, 'paths.bin'); return p.arrayBuffer(); })(), Breakables.load(m.report)]);
    const paths = new Paths(pb), map = new GtaMap(renderer, scene, quality, base, m, load); // текстуры карты создаются последними
    map.paths = paths; roadMask(paths); map.breaks = breaks; breaks?.attach(map); return map;
  }

  constructor(renderer, scene, quality, base, m, load = null) {
    this.load = load; this.gl = renderer.getContext(); this.m = m; this.base = base; this.scene = scene; this.cell = m.cell;
    const cls = Uint8Array.from(atob(m.texClass), (c) => c.charCodeAt(0));
    this.tex = new Textures(renderer, m.texSizes, cls, base, quality, load);
    this.u = { uPost: { value: 0 }, uFade: { value: 1 }, uNight: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uAmb: { value: new THREE.Vector3(0.2, 0.2, 0.2) }, uSun: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() }, ...snowU };
    this.mats = {};
    this.group = new THREE.Group(); this.group.name = 'GTA SA'; scene.add(this.group);
    this.hdDist = 220; this.lodDist = 1400; this.hour = 12;
    this.lists = {};
    for (const n of ['hd', 'lod', 'int']) this.lists[n] = Object.entries(m.cells[n]).map(([k, b]) => ({ k, n, b, st: 0 }));
    this.hdOf = new Map(this.lists.hd.map((c) => [c.k, c]));
    for (const c of this.lists.lod) c.hd = this.hdOf.get(c.k) || null;
    this.queue = []; this.flying = 0; this.t = 9; this.fails = 0;
    this.col = new Collision(base, m.cell, new Set(m.col), m.water, load);
    this.buildWater();
  }

  mat(c, k) {
    const key = c + '_' + k; return (this.mats[key] ??= this.newMat(c, k));
  }
  newMat(c, k, own = null) {
    const M = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, defines: { KIND: k }, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), uT: { value: this.tex.pools[c].t } }, fog: true, lights: true, transparent: k === 2, depthWrite: k !== 2 || !!own, side: k ? THREE.DoubleSide : THREE.FrontSide });
    Object.assign(M.uniforms, this.u, own);
    if (k === 2) { M.polygonOffset = true; M.polygonOffsetFactor = -1; M.polygonOffsetUnits = -2; }
    return M;
  }

  buildWater() {
    const v = [], idx = [];
    const add = (q) => { const s = v.length / 3; for (const p of q) v.push(...p); if (q.length === 4) idx.push(s, s + 1, s + 2, s + 1, s + 3, s + 2); else idx.push(s, s + 1, s + 2); };
    for (const q of this.m.water) add(q);
    const F = 9000; for (const [x0, z0, x1, z1] of [[-F, -F, F, -3000], [-F, 3000, F, F], [-F, -3000, -3000, 3000], [3000, -3000, F, 3000]]) add([[x0, 0, z0], [x1, 0, z0], [x0, 0, z1], [x1, 0, z1]]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(idx);
    this.waterU = { uTime: { value: 0 }, uDeep: { value: new THREE.Color('#0d3a4d') }, uSky: { value: new THREE.Color('#9cc0d8') } };
    const M = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.waterU }, fog: true, transparent: true, side: THREE.DoubleSide,
      vertexShader: 'varying vec3 vW;\n#include <fog_pars_vertex>\nvoid main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vec4 mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: `uniform float uTime; uniform vec3 uDeep,uSky; varying vec3 vW;
#include <common>
#include <fog_pars_fragment>
void main(){ vec2 p=vW.xz; float t=uTime;
 vec2 n=vec2(sin(p.x*.35+t*1.1+sin(p.y*.21+t*.7)*1.6)+.6*sin(p.y*1.1-t*1.7+p.x*.5), cos(p.y*.31-t*.9+sin(p.x*.27-t*.5)*1.7)+.6*sin(p.x*1.3+t*1.5-p.y*.4));
 vec3 V=cameraPosition-vW; float d=length(V); V/=d; vec3 N=normalize(vec3(n.x,14.+d*.08,n.y));
 float f=pow(1.-clamp(abs(dot(N,V)),0.,1.),4.)*.6+.06; vec3 c=mix(uDeep,uSky,f)+pow(max(0.,dot(N,normalize(V+vec3(.5,.7,.3)))),260.)*uSky*.25;
 gl_FragColor=vec4(c,mix(.93,.985,f));
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 #include <fog_fragment>
}` });
    M.uniforms.uTime = this.waterU.uTime; M.uniforms.uDeep = this.waterU.uDeep; M.uniforms.uSky = this.waterU.uSky;
    this.water = new THREE.Mesh(g, M); this.water.frustumCulled = false; this.water.renderOrder = -1; this.group.add(this.water);
  }

  // ---------- загрузка ячейки ----------
  async loadCell(c) {
    c.st = 1; const ids = [];
    try {
      const buf = this.load ? await this.load(`${c.n}/${c.k}.bin`) : await (async () => { const r = await fetch(`${this.base}${c.n}/${c.k}.bin`); if (!r.ok) throw httpError(r.status, c.n + '/' + c.k); return r.arrayBuffer(); })();
      if (c.drop) throw null;
      const hl = new Uint32Array(buf, 0, 1)[0], h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), base = 4 + hl;
      const slots = h.tex.map((id) => { if (id < 0) return null; const s = this.tex.acquire(id); ids.push(s); return s; });
      c.short = slots.some((s) => s && s.none);
      // ждём все: слой освобождается, только когда его запись закончилась
      const bad = (await Promise.allSettled(slots.map((s) => s && s.ready))).find((q) => q.status === 'rejected'); if (bad) throw bad.reason; if (c.drop) throw null;
      const layer = Uint16Array.from(slots, (s) => s ? s.layer : 0), meshes = [], gl = this.gl;
      for (const g of h.g) { const V = new Uint16Array(buf, base + g.v, g.n * 8); for (let i = 3; i < V.length; i += 8) V[i] = V[i] & 0xf000 | layer[V[i] & 0xfff]; } // номер текстуры ячейки → слой пула
      this.breaks?.grab(c, h, buf, base);
      for (const g of h.g) {
        const V = new Uint16Array(buf, base + g.v, g.n * 8);
        const G = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(V, 8);
        G.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); G.setAttribute('aL', new THREE.InterleavedBufferAttribute(ib, 1, 3)); G.setAttribute('aU', new THREE.InterleavedBufferAttribute(ib, 2, 4)); G.setAttribute('aC', new THREE.InterleavedBufferAttribute(ib, 2, 6));
        G.setIndex(new THREE.BufferAttribute(g.w === 4 ? new Uint32Array(buf, base + g.i, g.all) : new Uint16Array(buf, base + g.i, g.all), 1));
        const e = [0, 1, 2].map((k) => (h.hi[k] - h.o[k]) / h.s / 2); G.boundingSphere = new THREE.Sphere(new THREE.Vector3(...e), Math.hypot(...e)); G.boundingBox = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(...e.map((x) => x * 2)));
        const M = new THREE.Mesh(G, this.mat(g.c, g.k)); M.position.set(...h.o); M.scale.setScalar(h.s); M.updateMatrixWorld(); M.matrixAutoUpdate = false; M.userData = g; M.visible = false; M.receiveShadow = true; M.renderOrder = g.k === 2 ? 1 : 0;
        ib.onUpload(function () { this.array = null; g.glb = gl.getParameter(gl.ARRAY_BUFFER_BINDING); }); G.index.onUpload(function () { this.array = null; }); // копия в RAM не нужна; номер буфера помним, чтобы прятать сбитые предметы
        meshes.push(M);
      }
      c.meshes = meshes; c.ids = ids; c.st = 2; for (const M of meshes) this.group.add(M);
    } catch (e) {
      for (const s of ids) this.tex.release(s); c.st = 0;
      if (e) { c.retry = performance.now() + 4000; if (this.fails++ < 5) console.warn('[GTA SA]', kindOf(e), e.message || e); }
    }
    c.drop = false;
  }
  unload(c) {
    if (c.st === 1) { c.drop = true; return; }
    if (c.st !== 2) return;
    this.breaks?.dropCell(c);
    for (const M of c.meshes) { this.group.remove(M); M.geometry.dispose(); }
    for (const s of c.ids) this.tex.release(s); c.meshes = null; c.ids = null; c.st = 0;
  }
  dist(c, x, z) { const b = c.b; return Math.hypot(Math.max(b[0] - x, 0, x - b[3]), Math.max(b[2] - z, 0, z - b[5])); }

  update(dt, x, y, z) {
    this.waterU.uTime.value += dt; this.t += dt; this.col.update(x, z); this.breaks?.update(dt, x, z);
    if (this.t < 0.15) return; this.t = 0;
    const inside = y > 850, now = performance.now(), q = []; this.inside = inside; this.water.visible = !inside; setSnow(inside);
    const night = this.hour >= 20 || this.hour < 6;
    const show = (c, on, near) => { if (c.st !== 2) return; for (const M of c.meshes) { const g = M.userData, v = on && (!g.t || (g.t === 2) === night) && (near || g.far > 0); M.visible = v; if (v) M.geometry.setDrawRange(0, near ? g.all : g.far); } };
    const want = (c, d, R, pr) => { c.d = d; if (d < R) { c.drop = false; if (!c.st && !(c.retry > now)) q.push([pr + d, c]); } else if (d > R + 90 && c.st) this.unload(c); };
    for (const c of this.lists.hd) { const d = this.dist(c, x, z); want(c, inside ? 1e9 : d, this.hdDist + 50, 0); c.on = !inside && c.st === 2 && d < this.hdDist; show(c, c.on, d < this.nearDist()); }
    for (const c of this.lists.lod) { const d = this.dist(c, x, z); want(c, inside ? 1e9 : d, this.lodDist, 150); show(c, !inside && d < this.lodDist && !c.hd?.on, true); }
    for (const c of this.lists.int) { const d = this.dist(c, x, z), v = inside && Math.abs((c.b[1] + c.b[4]) / 2 - y) < 700; want(c, v ? d : 1e9, 60, 0); show(c, v && d < 60, true); }
    q.sort((a, b) => a[0] - b[0]); this.queue = q.map((a) => a[1]); this.pump();
    // ячейке не хватило места под текстуры (быстрый переезд) — перечитать, когда соседние освободятся
    if (!q.length && !this.flying) for (const l of ['hd', 'lod', 'int']) { const c = this.lists[l].find((c) => c.short && c.st === 2 && !(c.again > now)); if (c) { c.again = now + 20000; this.unload(c); break; } }
  }
  nearDist() { return Math.min(110, this.hdDist * 0.55); }
  pump() { while (this.flying < 6 && this.queue.length) { const c = this.queue.shift(); if (c.st) continue; this.flying++; this.loadCell(c).finally(() => { this.flying--; this.pump(); }); } }

  ready(x, z) { return this.col.has(x, z) && !this.lists.hd.some((c) => c.st !== 2 && this.dist(c, x, z) < 60 && !(c.retry > performance.now())); }
  // Дождаться земли и ближних домов вокруг точки (старт игры, телепорт)
  async preload(x, y, z, ms = 20000) {
    const t0 = performance.now(), T = this.tex.turns; T.fast++;
    try {
      await this.col.ensure(x, z);
      for (;;) {
        this.t = 9; this.update(0, x, y, z); const L = y > 850 ? this.lists.int : this.lists.hd;
        if (!L.some((c) => c.d < 90 && c.st !== 2 && !(c.retry > performance.now())) || performance.now() - t0 > ms) break;
        await new Promise((r) => setTimeout(r, 60));
      }
    } finally { T.fast--; }
    this.t = 9; this.update(0, x, y, z);
  }
  stats() { const n = (l) => l.filter((c) => c.st === 2).length; return { hd: n(this.lists.hd), lod: n(this.lists.lod), int: n(this.lists.int), queue: this.queue.length, tex: this.tex.slots.size, texOver: this.tex.over, free: this.tex.pools.map((p) => p.free.length), etc: this.tex.etc, bc: this.tex.bc, cut: this.tex.cut || 0, col: this.col.cells.size, fails: this.fails }; }
  // День/ночь: k 0…1, цвет солнца и неба
  light(k, dusk, hour, fog, dir, wx = null) {
    this.hour = hour; const u = this.u, d = 1 - k; u.uNight.value = k;
    u.uTint.value.set(1.12 + dusk * 0.12, 1.12 - dusk * 0.04, 1.1 - dusk * 0.18);
    u.uAmb.value.set(0.2 * d + 0.17 * k + 0.05 * d + dusk * 0.04, 0.2 * d + 0.19 * k + 0.055 * d, 0.21 * d + 0.26 * k + 0.08 * d); // ночью — лунный свет, чтобы дорогу было видно
    u.uSun.value.set(0.26, 0.24, 0.2 - dusk * 0.1).multiplyScalar(d); if (dir) u.uDir.value.copy(dir).normalize();
    if (wx) { const o = 1 - wx.dark * 0.2 - wx.sand * 0.08, a = wx.amb; u.uTint.value.multiplyScalar(o); if (wx.sand) { u.uTint.value.y *= 1 - wx.sand * 0.12; u.uTint.value.z *= 1 - wx.sand * 0.32; } u.uAmb.value.x += a[0] * 0.35 + wx.flash * 0.35; u.uAmb.value.y += a[1] * 0.35 + wx.flash * 0.38; u.uAmb.value.z += a[2] * 0.35 + wx.flash * 0.45; u.uSun.value.multiplyScalar(1 - wx.dark * 0.85); }
    this.waterU.uSky.value.copy(fog); this.waterU.uDeep.value.setRGB(0.012, 0.075, 0.1).multiplyScalar(1 - k * 0.85);
  }
  zoneKey(x, z) { let r = null, a = 1e12; for (const q of this.m.zones) { const b = q.b; if (q.k !== 'UNUSED' && x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]) { const s = (b[2] - b[0]) * (b[3] - b[1]); if (s < a) { a = s; r = q.k; } } } return r; }
  zoneAt(x, z) { let r = null, a = 1e12; for (const q of this.m.zones) { const b = q.b; if (q.k !== 'UNUSED' && x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]) { const s = (b[2] - b[0]) * (b[3] - b[1]); if (s < a) { a = s; r = ZONE_NAMES[q.k] || q.n; } } } return r; }
}
