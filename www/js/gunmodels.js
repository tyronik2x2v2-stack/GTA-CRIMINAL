// Низкополигональные модели оружия для игрового персонажа.
// Начало координат находится около хвата, ствол направлен вдоль +Z.
import * as THREE from '../lib/three.module.min.js';

import { mergeGeometries } from '../lib/addons/utils/BufferGeometryUtils.js';

const M = (color, metalness = 0.75, roughness = 0.35) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
const STEEL = M('#2b2e33'), BLACK = M('#141518', 0.5, 0.5), POLY = M('#222326', 0.1, 0.8),
  WOOD = M('#7a4a24', 0.05, 0.6), TAN = M('#7d6f4f', 0.1, 0.75), YELLOW = M('#f2c200', 0.1, 0.5);

function prof(g, m, w, pts) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const b = Math.min(0.004, w / 5);
  const geo = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 1 });
  geo.translate(0, 0, -(w - 2 * b) / 2);
  geo.rotateY(-Math.PI / 2);
  g.add(new THREE.Mesh(geo, m));
}
function tube(g, m, r, z0, z1, y) {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, z1 - z0, 10), m);
  o.rotation.x = Math.PI / 2; o.position.set(0, y, (z0 + z1) / 2); g.add(o);
}
function trigger(g, z) {
  prof(g, BLACK, 0.01, [[z, 0.005], [z, -0.035], [z + 0.06, -0.035], [z + 0.07, 0.005], [z + 0.06, 0.005], [z + 0.053, -0.027], [z + 0.008, -0.027], [z + 0.008, 0.005]]);
  prof(g, STEEL, 0.006, [[z + 0.025, 0.005], [z + 0.022, -0.02], [z + 0.03, -0.022], [z + 0.036, 0.005]]);
}
const EDGE = M('#697485', 0.82, 0.26), INLAY = M('#b99b64', 0.6, 0.32);
const tips = { pistol:[.045,.182], smg:[.043,.31], rifle:[.042,.66], shotgun:[.052,.66], taser:[.04,.158] };
function detail(g, kind) {
  const box = (m,x,y,z,w,h,l) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,l),m);
    mesh.position.set(x,y,z);
    g.add(mesh);
  };
  const [y,z] = tips[kind];
  if (kind !== 'taser') {
    const radius = kind === 'shotgun' ? .015 : kind === 'pistol' ? .009 : .012;
    tube(g,EDGE,radius,z-.006,z+.002,y);
    tube(g,BLACK,radius*.73,z+.002,z+.003,y);
  }
  if (kind === 'pistol') {
    for(let i=0;i<7;i++) box(EDGE,0,.045,-.025+i*.006,.035,.029,.002);
    box(BLACK,0,-.094,-.035,.037,.009,.056);
    box(INLAY,0,.075,.154,.005,.005,.006);
  } else if (kind === 'shotgun') {
    for(let i=0;i<11;i++) box(BLACK,0,.015,.253+i*.015,.052,.047,.004);
    box(POLY,0,-.03,-.335,.045,.115,.019);
    box(EDGE,0,.068,.073,.021,.008,.154);
  } else if (kind === 'taser') {
    box(BLACK,0,.058,.028,.04,.013,.115);
    for(let i=0;i<4;i++) box(YELLOW,0,.04,.144+i*.004,.044,.027,.002);
  } else {
    const rifle = kind === 'rifle';
    box(EDGE,0,.078,.057,.03,.009,.19);
    for(let i=0;i<13;i++) box(BLACK,0,.086,-.027+i*.014,.035,.008,.008);
    if (rifle) {
      box(POLY,0,-.008,-.304,.046,.105,.015);
      for(let i=0;i<5;i++) box(BLACK,0,.048,.252+i*.024,.053,.012,.012);
    } else {
      box(POLY,0,-.007,-.225,.029,.093,.016);
      box(BLACK,0,-.17,.126,.035,.014,.051);
    }
  }
  for (const side of [-1,1]) {
    const width = kind === 'taser' ? .02 : kind === 'pistol' ? .017 : .023;
    box(EDGE,side*width,.036,.072,.003,.018,.046);
    box(BLACK,side*(width+.002),.036,.072,.002,.011,.039);
    box(INLAY,side*width,.026,.002,.004,.009,.012);
  }
}

// Batch static parts by finish, keep the animated slide and fore-end independent.
function build(kind, fn) {
  return () => {
    const g = new THREE.Group();
    fn(g);
    detail(g,kind);
    const batches = new Map();
    for (const o of [...g.children]) {
      o.updateMatrix();
      const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
      geo.applyMatrix4(o.matrix);
      geo.computeBoundingBox();
      const b = geo.boundingBox;
      const moving = kind === 'pistol' && b.min.y >= .024 && b.min.z < .167 ||
        kind === 'shotgun' && b.min.z > .22 && b.max.z < .45 && b.max.y < .045;
      const key = o.material.uuid + (moving ? '-motion' : '');
      if (!batches.has(key)) batches.set(key,{parts:[],material:o.material,moving});
      batches.get(key).parts.push(geo);
      g.remove(o);
    }
    for (const {parts,material,moving} of batches.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(parts),material);
      mesh.castShadow = true;
      if (moving) mesh.name = 'cycle';
      g.add(mesh);
    }
    const tip = new THREE.Object3D();
    tip.name = 'muzzle';
    tip.position.set(0,...tips[kind]);
    g.add(tip);
    return g;
  };
}

export const GUN_MODELS = {
  pistol: build('pistol', (g) => {
    prof(g, STEEL, 0.034, [[-0.04, 0.025], [-0.035, 0.066], [0.165, 0.066], [0.175, 0.055], [0.175, 0.025]]);
    prof(g, BLACK, 0.03, [[-0.035, 0.025], [0.165, 0.025], [0.16, 0.005], [0.03, 0.005], [0.01, -0.01], [-0.03, 0.0], [-0.045, 0.02]]);
    prof(g, POLY, 0.032, [[-0.032, 0.005], [0.018, 0.005], [-0.008, -0.095], [-0.062, -0.09]]);
    trigger(g, 0.012);
    prof(g, BLACK, 0.008, [[0.15, 0.066], [0.152, 0.077], [0.163, 0.066]]);
    prof(g, BLACK, 0.022, [[-0.032, 0.066], [-0.03, 0.077], [-0.016, 0.077], [-0.016, 0.066]]);
    tube(g, BLACK, 0.008, 0.17, 0.182, 0.045);
  }),
  rifle: build('rifle', (g) => {
    prof(g, STEEL, 0.045, [[-0.07, 0.0], [-0.07, 0.075], [0.22, 0.075], [0.22, 0.015], [0.18, 0.0]]);
    prof(g, WOOD, 0.052, [[0.22, 0.015], [0.22, 0.062], [0.38, 0.058], [0.38, 0.022]]);
    prof(g, WOOD, 0.04, [[-0.07, 0.065], [-0.3, 0.045], [-0.31, -0.055], [-0.27, -0.06], [-0.07, 0.008]]);
    prof(g, POLY, 0.03, [[-0.025, 0.002], [0.025, 0.002], [-0.005, -0.09], [-0.052, -0.082]]);
    prof(g, BLACK, 0.028, [[0.095, 0.005], [0.165, 0.005], [0.185, -0.075], [0.235, -0.15], [0.175, -0.175], [0.12, -0.1]]);
    trigger(g, 0.015);
    tube(g, STEEL, 0.011, 0.38, 0.62, 0.042);
    tube(g, STEEL, 0.009, 0.22, 0.46, 0.074);
    tube(g, BLACK, 0.016, 0.61, 0.66, 0.042);
    prof(g, BLACK, 0.012, [[0.54, 0.045], [0.55, 0.105], [0.565, 0.105], [0.585, 0.045]]);
    prof(g, BLACK, 0.03, [[0.18, 0.075], [0.19, 0.098], [0.215, 0.098], [0.22, 0.075]]);
  }),
  smg: build('smg', (g) => {
    prof(g, BLACK, 0.046, [[-0.07, 0.01], [-0.07, 0.075], [0.21, 0.075], [0.23, 0.06], [0.23, 0.01], [0.14, 0.0], [-0.02, 0.0]]);
    prof(g, POLY, 0.032, [[-0.025, 0.002], [0.025, 0.002], [0.0, -0.09], [-0.048, -0.085]]);
    prof(g, STEEL, 0.026, [[0.085, 0.002], [0.125, 0.002], [0.145, -0.17], [0.105, -0.175]]);
    trigger(g, 0.012);
    tube(g, STEEL, 0.012, 0.23, 0.31, 0.043);
    tube(g, BLACK, 0.018, 0.23, 0.26, 0.043);
    prof(g, STEEL, 0.012, [[-0.07, 0.06], [-0.22, 0.055], [-0.23, -0.035], [-0.21, -0.035], [-0.2, 0.038], [-0.07, 0.04]]);
    prof(g, BLACK, 0.014, [[0.18, 0.075], [0.19, 0.103], [0.2, 0.075]]);
    prof(g, BLACK, 0.024, [[-0.05, 0.075], [-0.045, 0.098], [-0.025, 0.098], [-0.02, 0.075]]);
  }),
  shotgun: build('shotgun', (g) => {
    prof(g, STEEL, 0.044, [[-0.06, 0.0], [-0.06, 0.07], [0.15, 0.07], [0.15, 0.0]]);
    tube(g, STEEL, 0.014, 0.15, 0.66, 0.052);
    tube(g, BLACK, 0.012, 0.15, 0.56, 0.022);
    prof(g, WOOD, 0.05, [[0.23, -0.002], [0.24, 0.038], [0.42, 0.038], [0.43, 0.004], [0.41, -0.006], [0.25, -0.008]]);
    prof(g, WOOD, 0.042, [[-0.06, 0.062], [-0.12, 0.035], [-0.33, 0.03], [-0.34, -0.085], [-0.3, -0.09], [-0.1, -0.025], [-0.075, -0.06], [-0.035, -0.055], [-0.01, 0.002]]);
    trigger(g, 0.005);
    prof(g, TAN, 0.008, [[0.63, 0.064], [0.636, 0.076], [0.646, 0.064]]);
  }),
  taser: build('taser', (g) => {
    prof(g, YELLOW, 0.038, [[-0.035, 0.015], [-0.03, 0.065], [0.13, 0.068], [0.14, 0.05], [0.14, 0.015], [0.05, 0.005]]);
    prof(g, BLACK, 0.032, [[-0.032, 0.015], [0.022, 0.01], [-0.008, -0.095], [-0.058, -0.088]]);
    trigger(g, 0.012);
    prof(g, BLACK, 0.042, [[0.138, 0.018], [0.138, 0.064], [0.158, 0.064], [0.158, 0.018]]);
  }),
};
