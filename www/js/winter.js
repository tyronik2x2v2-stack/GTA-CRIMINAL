// Зима: когда идёт сезон, снег на карте GTA SA и следы на нём. Новогодние украшения — в newyear.js.
// Снег ложится прямо в шейдере карты: на всё, что смотрит вверх, а с проезжей части его сгребают (маска дорог).
import * as THREE from '../lib/three.module.min.js';
import { G } from './state.js';

// Зима — с декабря по февраль, праздник — с 15 декабря по 14 января (старый Новый год)
export function season(now = new Date()) {
  const m = now.getMonth(), d = now.getDate();
  return { winter: m === 11 || m < 2, ny: (m === 11 && d >= 15) || (m === 0 && d < 15) };
}
const S = season();
// включено ли оформление: игрок может убрать его в настройках
export const isWinter = () => (S.winter || G.ruWorld) && G.settings?.winter !== false; // на сервере «Русская зима» зима круглый год
export const isNewYear = () => S.ny && G.settings?.winter !== false;

export const snowU = { uSnow: { value: 0 }, uRoad: { value: null } };
export const setSnow = (inside) => { snowU.uSnow.value = isWinter() && !inside ? 1 : 0; };

// snowOf → цвет снега и сколько его в этой точке. o — открытость небу, d — расстояние до камеры
export const SNOW = `
uniform float uSnow; uniform sampler2D uRoad;
float sh(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float sn2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(sh(i),sh(i+vec2(1,0)),f.x),mix(sh(i+vec2(0,1)),sh(i+vec2(1,1)),f.x),f.y); }
vec4 snowOf(vec3 t,vec3 N,vec3 W,float d,float o){
  if(uSnow<=0.) return vec4(0.);
  float up=smoothstep(.45,.8,N.y), leaf=smoothstep(.0,.07,t.g-max(t.r*.93,t.b));
  #if KIND==1
    leaf=max(leaf,smoothstep(1.05,1.3,min(t.r,t.g)/(t.b+.004))*step(t.b,.5)); // сухие листья пальм и хвоя
  #endif
  if(up+leaf<=0.) return vec4(0.);
  float n=sn2(W.xz*.31)*.6+sn2(W.xz*1.9)*.4, lum=dot(t,vec3(.35,.45,.2)), a=up*(.86+.14*n);
  vec2 r=W.xz/6000.+.5; float rd=texture2D(uRoad,r).r*(1.-leaf);
  a*=mix(1.,.1+.55*smoothstep(.52,.8,n),rd); // дорога: асфальт с наметённым снегом
  a=max(a,leaf*(.38+.34*n));                 // листва и трава в инее
  float k=.8+.13*n+.12*lum; if(d<26.) k+=step(.988,sh(floor(W.xz*34.)))*.16*(1.-d/26.); // искры рядом с игроком
  return vec4(vec3(.92,.965,1.03)*k,a*o*uSnow);
}`;

// Маска проезжей части 2048×2048 на всю карту: 1 — полоса, к обочине спадает до 0. Строится по графу дорог.
const MASK = 2048, SIZE = 6000;
export function roadMask(P) {
  if (!S.winter) { snowU.uRoad.value = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat); snowU.uRoad.value.needsUpdate = true; return; }
  const m = new Uint8Array(MASK * MASK), px = SIZE / MASK, H = SIZE / 2;
  for (let i = 0; i < P.n; i++) {
    if (!P.car(i) || P.f[i] & 2) continue;
    for (let k = P.s[i]; k < P.s[i + 1]; k++) {
      const j = P.to[k]; if (!P.car(j) || P.f[j] & 2) continue; const La = P.lane[k], back = La >> 3, on = La & 7; if (j < i && back) continue; // встречная связь уже нарисована
      const ax = P.x(i), az = P.z(i), dx = P.x(j) - ax, dz = P.z(j) - az, l = dx * dx + dz * dz || 1, w = P.p[i * 4 + 3] / 2 + Math.max(1, on + back) * 2.5, R = w + 3;
      const x0 = Math.max(0, Math.floor((Math.min(ax, ax + dx) - R + H) / px)), x1 = Math.min(MASK - 1, Math.ceil((Math.max(ax, ax + dx) + R + H) / px)), z0 = Math.max(0, Math.floor((Math.min(az, az + dz) - R + H) / px)), z1 = Math.min(MASK - 1, Math.ceil((Math.max(az, az + dz) + R + H) / px));
      for (let q = z0; q <= z1; q++) for (let p = x0; p <= x1; p++) { const X = (p + 0.5) * px - H - ax, Z = (q + 0.5) * px - H - az, u = Math.max(0, Math.min(1, (X * dx + Z * dz) / l)), D = Math.hypot(X - dx * u, Z - dz * u), v = D < w - 1 ? 255 : D > R ? 0 : 255 * (R - D) / 4; if (v > m[q * MASK + p]) m[q * MASK + p] = v; }
    }
  }
  const t = new THREE.DataTexture(m, MASK, MASK, THREE.RedFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; snowU.uRoad.value = t;
}
