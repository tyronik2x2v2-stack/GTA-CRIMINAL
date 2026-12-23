// Небо и погода GTA SA: цвета из timecyc.dat (sky.json) по часам и районам, дождь, гроза, туман, песчаная буря.
// Погода считается из общего времени, поэтому у всех игроков она одна и та же.
import * as THREE from 'three';
import { G, clamp, lerp } from './state.js';
import { UNPOST } from './gtasa-map.js';
import { gplay, hold } from './gtasound.js';

const HOURS = [0, 5, 6, 7, 12, 19, 20, 22, 24], SLOT = 11 * 60; // погода меняется раз в 11 минут
// район → [погода, вес, осадки]
const REGION = {
  la: [['EXTRASUNNY_LA', 4], ['SUNNY_LA', 4], ['EXTRASUNNY_SMOG_LA', 2], ['SUNNY_SMOG_LA', 2], ['CLOUDY_LA', 3], ['RAINY_SF', 1.2, 'rain']],
  sf: [['SUNNY_SF', 4], ['EXTRASUNNY_SF', 3], ['CLOUDY_SF', 3], ['RAINY_SF', 2, 'storm'], ['FOGGY_SF', 2]],
  lv: [['SUNNY_VEGAS', 5], ['EXTRASUNNY_VEGAS', 4], ['CLOUDY_VEGAS', 2]],
  country: [['EXTRASUNNY_COUNTRYSIDE', 3], ['SUNNY_COUNTRYSIDE', 4], ['CLOUDY_COUNTRYSIDE', 3], ['RAINY_COUNTRYSIDE', 2.2, 'storm']],
  desert: [['EXTRASUNNY_DESERT', 4], ['SUNNY_DESERT', 4], ['SANDSTORM_DESERT', 1.6, 'sand']],
};
let SKY = null, dome = null, drops = null, cur = null, from = null, k = 1, lastT = 0, flash = 0, nextBolt = 6, covered = 0, coverT = 0;
export const weather = { name: '', rain: 0, sand: 0, storm: 0, cloud: 0, dark: 0, force: null, far: 1 };

export async function loadSky() { if (SKY) return true; try { const r = await fetch('assets/gta/sky.json'); if (r.ok) { const l = await r.json(); SKY = new Map(l.map((w) => [w.n, w.h])); } } catch { /* закрытая часть не скачана */ } return !!SKY; }
const hash = (n) => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
function regionAt(x, z) {
  // границы городов и пустыни из info.zon
  if (x > 44 && z > 768) return 'la'; if (x < -1213 && z > -1659 && z < 1115) return 'sf';
  if (z < -596) return x > 869 ? 'lv' : 'desert'; return 'country';
}
function pick(x, z) {
  const l = REGION[regionAt(x, z)] || REGION.la; if (weather.force) { for (const r of Object.values(REGION)) for (const w of r) if (w[0] === weather.force) return w; }
  const sum = l.reduce((a, w) => a + w[1], 0); let r = hash(Math.floor(Date.now() / 1000 / SLOT) * 7 + regionAt(x, z).length * 131) * sum; for (const w of l) if ((r -= w[1]) <= 0) return w; return l[0];
}
const F3 = ['amb', 'top', 'bot', 'sun', 'cloud', 'low', 'water'], F1 = ['size', 'shadow', 'far', 'fog'], A = {}, B = {}, R = {};
function at(name, h, o) {
  const H = SKY.get(name); let i = 0; while (i < 7 && h >= HOURS[i + 1]) i++; const a = H[i], b = H[(i + 1) % 8], t = clamp((h - HOURS[i]) / (HOURS[i + 1] - HOURS[i]), 0, 1);
  for (const f of F3) { o[f] ??= [0, 0, 0]; for (let c = 0; c < 3; c++) o[f][c] = lerp(a[f][c], b[f][c], t) / 255; } for (const f of F1) o[f] = lerp(a[f], b[f], t); return o;
}
function build() {
  dome = new THREE.Mesh(new THREE.SphereGeometry(3800, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false,
    uniforms: { top: { value: new THREE.Vector3() }, bot: { value: new THREE.Vector3() }, low: { value: new THREE.Vector3() }, cl: { value: new THREE.Vector3() }, sunC: { value: new THREE.Vector3() }, dir: { value: new THREE.Vector3(0, 1, 0) }, size: { value: 1 }, moon: { value: 0 }, cover: { value: 0.4 }, t: { value: 0 }, flash: { value: 0 }, uPost: { value: 0 } },
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); gl_Position.z=gl_Position.w*.99999; }',
    fragmentShader: `varying vec3 d; uniform vec3 top,bot,low,cl,sunC,dir; uniform float size,moon,cover,t,flash,uPost;
${UNPOST}
float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
void main(){
  vec3 D=normalize(d); float y=max(D.y,0.); vec3 c=mix(bot,top,smoothstep(0.,.42,y));
  float s=dot(D,dir), sc=smoothstep(-.02,.06,dir.y);
  if(moon<.5){ c+=sunC*(pow(max(s,0.),600./size)*.55+pow(max(s,0.),24.)*.16)*sc; c=mix(c,vec3(1.,.98,.92),smoothstep(.99955-.0002*size,.9998,s)*sc*sunC.r); }
  else c=mix(c,vec3(.93,.95,1.),smoothstep(.99955,.9997,s));
  if(D.y>.015){ vec2 p=D.xz/(D.y+.12)*1.25+t*.004; float n=n2(p)*.5+n2(p*2.1+7.)*.27+n2(p*4.3+3.)*.15+n2(p*8.7)*.08;
    float a=smoothstep(1.-cover,1.-cover+.32,n+.12)*smoothstep(.015,.2,D.y); vec3 k=mix(low,min(low+.22*sunC,vec3(1.)),smoothstep(.45,.9,n)*(1.-moon)); k=mix(k,k*.72+cl*.3,smoothstep(.6,1.,cover)); c=mix(c,k,a*.82); }
  c+=flash*vec3(.55,.6,.75); if(uPost>0.) c=unPost(min(c,vec3(.98))); gl_FragColor=vec4(c,1.); }` }));
  dome.frustumCulled = false; dome.renderOrder = -100; G.scene.add(dome);
  // капли и песок: один набор отрезков, который едет вместе с камерой
  const N = G.settings?.graphics === 'low' ? 1100 : 2600, p = new Float32Array(N * 6), e = new Float32Array(N * 2); for (let i = 0; i < N; i++) { const a = [Math.random(), Math.random(), Math.random()]; p.set(a, i * 6); p.set(a, i * 6 + 3); e[i * 2 + 1] = 1; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1));
  drops = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { t: { value: 0 }, vel: { value: new THREE.Vector3() }, len: { value: 0.05 }, col: { value: new THREE.Vector4() }, box: { value: new THREE.Vector3(15, 11, 15) } },
    vertexShader: 'attribute float e; uniform float t,len; uniform vec3 vel,box; varying float a; void main(){ vec3 q=position*box+vel*t; q=mod(q-cameraPosition,box)-box*.5; a=1.-smoothstep(.6,1.,length(q.xz)/(box.x*.5)); q+=cameraPosition+vel*len*e; gl_Position=projectionMatrix*viewMatrix*vec4(q,1.); }',
    fragmentShader: 'uniform vec4 col; varying float a; void main(){ gl_FragColor=vec4(col.rgb,col.a*a); }' }));
  drops.frustumCulled = false; drops.renderOrder = 8; drops.visible = false; G.scene.add(drops);
}
// Раз в 0,16 с из updateSky: цвета и сила погоды. false — неба GTA нет, рисуется прежнее
export function skyColors(h, night, dir) {
  if (!SKY || !G.world?.gta) return null; if (!dome) build();
  const pl = G.player, now = performance.now() / 1000, dt = Math.min(1, now - lastT || 0.16); lastT = now;
  const w = pick(pl.x, pl.z), jump = pl._wx != null && Math.hypot(pl.x - pl._wx, pl.z - pl._wz) > 400; pl._wx = pl.x; pl._wz = pl.z;
  if (!cur || jump) { cur = from = w; k = 1; } else if (w[0] !== cur[0]) { from = cur; cur = w; k = 0; } k = Math.min(1, k + dt / (weather.force ? 3 : 25));
  at(cur[0], h, B); if (k < 1) { at(from[0], h, A); for (const f of F3) { R[f] ??= [0, 0, 0]; for (let c = 0; c < 3; c++) R[f][c] = lerp(A[f][c], B[f][c], k); } for (const f of F1) R[f] = lerp(A[f], B[f], k); } else Object.assign(R, structuredClone(B));
  const p = (q, t) => (cur[2] === t ? k : 0) + (from[2] === t && from !== cur ? 1 - k : 0), wet = p(0, 'rain') + p(0, 'storm');
  weather.name = cur[0]; weather.storm = p(0, 'storm'); weather.rain = clamp(wet * 1.4 - 0.4, 0, 1); weather.sand = p(0, 'sand');
  const cloud = (n) => (/CLOUDY|RAINY/.test(n) ? 0.86 : /FOGGY|SAND/.test(n) ? 0.95 : /EXTRA/.test(n) ? 0.3 : 0.48); weather.cloud = lerp(cloud(from[0]), cloud(cur[0]), k); weather.dark = clamp((weather.cloud - 0.5) * 2, 0, 1);
  const thick = (n) => (/FOGGY/.test(n) ? 0.3 : /SAND/.test(n) ? 0.22 : /RAINY/.test(n) ? 0.6 : /CLOUDY|SMOG/.test(n) ? 0.8 : 1); weather.far = lerp(thick(from[0]), thick(cur[0]), k);
  for (let i = 0; i < 3; i++) R.top[i] = lerp(R.top[i], R.bot[i] * 0.85, weather.dark * 0.8);
  const u = dome.material.uniforms; u.top.value.fromArray(R.top); u.bot.value.fromArray(R.bot); u.low.value.fromArray(R.low); u.cl.value.fromArray(R.cloud); u.sunC.value.fromArray(R.sun).multiplyScalar(1 - weather.dark * 0.9); u.size.value = clamp(R.size, 0.4, 4); u.dir.value.copy(dir); u.moon.value = night > 0.5 ? 1 : 0; u.cover.value = weather.cloud;
  u.uPost.value = G.world.map.u.uPost.value; R.fogC = R.bot; return R;
}
export function skyVisible(on) { if (dome) dome.visible = on; if (drops && !on) drops.visible = false; }
// Каждый кадр: движение капель, молнии, звук дождя
export function updateWeather(dt) {
  if (!dome) return; const inside = !!G.interior, c = G.camera.position; dome.visible = !inside; dome.material.uniforms.t.value += dt; flash = Math.max(0, flash - dt * 3.5);
  if ((coverT -= dt) <= 0) { coverT = 0.4; let r = 1; try { r = G.world.col.ray(c.x, c.y + 0.4, c.z, c.x, c.y + 40, c.z); } catch { /* район ещё грузится */ } covered = r < 1 ? 1 : 0; }
  const wet = weather.rain, sand = weather.sand, on = !inside && !covered && (wet > 0.03 || sand > 0.03); drops.visible = on;
  const u = drops.material.uniforms; if (on) { u.t.value += dt; if (sand > wet) { u.vel.value.set(17, -1.2, 6); u.len.value = 0.035; u.col.value.set(0.78, 0.62, 0.42, 0.5 * sand); } else { const n = 0.55 + 0.45 * (1 - (dome.material.uniforms.moon.value || 0)); u.vel.value.set(2.2, -23, 1); u.len.value = 0.03; u.col.value.set(0.74 * n, 0.8 * n, 0.88 * n, 0.5 * wet); } }
  if (wet > 0.03) hold('rain', G.player.vehicle ? 'rain_car' : 'rain', (inside ? 0.08 : covered ? 0.22 : 0.4) * wet, { keep: 0.5 }); if (sand > 0.03 && !inside) hold('sand', 'rain', 0.2 * sand, { rate: 0.45, keep: 0.5 });
  if (weather.storm > 0.6 && (nextBolt -= dt) <= 0) { nextBolt = 7 + Math.random() * 22; if (!inside) flash = 1; const far = Math.random(); gplay('explode_far', { gain: 0.9 - far * 0.5, rate: 0.55 + Math.random() * 0.15, delay: 0.25 + far * 2.5, wet: 0.5, lowpass: 1400 }); }
  dome.material.uniforms.flash.value = flash * flash * 0.8; weather.flash = flash;
}
