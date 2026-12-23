// Описания своих машин для build.mjs. Координаты — в осях модели: нос в −Z, левый борт в −X, земля y = 0, метры.
// role(материал, центр треугольника, {node, n, t}) → роль детали или null, если её не видно.
const WH = (c) => `wheel_${c[2] < 0 ? 'F' : 'R'}${c[0] < 0 ? 'L' : 'R'}`; // колесо по месту
const OCT = (x, y, r) => Array.from({ length: 10 }, (_, i) => [x + Math.cos((i / 5) * Math.PI) * r, y + Math.sin((i / 5) * Math.PI) * r]);
// ВАЗ-2109: одна развёртка на три варианта — обычная, такси и ДПС
const LADA9 = ({ credit, paint, civil }) => ({
  credit, at: { scale: 0.1003, move: [0, 0.832, 0] }, comps: true, skins: ['Skin'],
  role: (m, c, { b, n }) => {
    if (/^Whells/.test(m)) return { role: 'WheelT', wheel: WH(c) }; if (/^Cleaner/.test(m)) return 'Trim'; if (/^Mirror/.test(m)) return 'MirrorT';
    if (/^taxycap/.test(m)) return civil ? null : 'TaxiSign';
    if (/^Flash/.test(m)) return b.n > 9000 ? 'Trim' : b[0][0] > 0.2 ? 'SirenRed' : b[0][1] < -0.2 ? 'SirenBlue' : b.n > 1000 ? 'SirenBar' : 'Trim';
    return b.n < 100 && c[1] < 0.42 ? 'Under' : n[1] < -0.6 && c[1] < 0.42 ? 'Under' : paint;
  },
  keep: { WheelT: 0.45, Trim: 0.12, MirrorT: 0.4, TaxiSign: 0.3, SirenRed: 0.3, SirenBlue: 0.3, SirenBar: 0.5 }, err: { Trim: 0.05, WheelT: 0.04 }, dam: 1,
  prep: civil && (async ({ d, pixels, sharp }) => { // чистый белый кузов: надписи такси закрашиваются, краску меняет игра
    const tex = d.getRoot().listMaterials().find((m) => /BASE/.test(m.getName())).getBaseColorTexture(), { data, info } = await sharp(tex.getImage()).removeAlpha().resize(1024, 1024).raw().toBuffer({ resolveWithObject: true });
    const { data: o } = await sharp(process.env.DPS_SKIN).removeAlpha().resize(1024, 1024).raw().toBuffer({ resolveWithObject: true }), out = Buffer.from(data), mask = new Uint8Array(data.length / 3), S = info.width;
    for (let i = 0; i < data.length; i += 3) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]], [R, G, B] = [o[i], o[i + 1], o[i + 2]], yel = r > 95 && r - b > 60 && g > r * 0.55 && g < r * 0.92, dark = r < 120 && r - b < 75;
      if (R > 120 && R - B > 60 && G > R * 0.5) continue; // оранжевый угол фонаря
      if (!(yel || (dark && Math.max(R, G, B) > 78))) continue; mask[i / 3] = 1;
      const v = yel && r / 246 > 0.88 ? Math.min(1, r / 246) : 0.97; out[i] = out[i + 1] = out[i + 2] = Math.round(v * 246);
    }
    for (let k = 0; k < 3; k++) { const m = mask.slice(); for (let y = 6; y < S - 6; y++) for (let x = 6; x < S - 6; x++) { const j = y * S + x; if (m[j]) continue; let n = 0; for (let a = -6; a <= 6; a += 2) for (let b = -6; b <= 6; b += 2) n += m[(y + a) * S + x + b]; if (n > 27) { mask[j] = 1; out[j * 3] = out[j * 3 + 1] = out[j * 3 + 2] = 239; } } } // мелкие остатки надписей
    tex.setImage(await sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer()).setMimeType('image/png');
  }),
  keepTex: { [paint]: { size: 1024, q: 82 }, HeadLight: { size: 1024, q: 82 }, TailLight: { size: 1024, q: 82 }, WheelT: { size: 256 }, MirrorT: { size: 128 }, TaxiSign: { size: 256 }, SirenBar: { size: 256 } },
  look: { [paint]: ['#ffffff', 0.15, 0.4], WheelT: ['#8c8c8c', 0.1, 0.75], MirrorT: ['#ffffff', 0.2, 0.4], TaxiSign: ['#ffffff', 0, 0.5, '#806010'], HeadLight: ['#ffffff', 0.2, 0.15, '#8a8a80'], TailLight: ['#ffffff', 0.1, 0.2, '#8a5048'], SirenRed: ['#c01818', 0.1, 0.2, '#ff1010'], SirenBlue: ['#1840c0', 0.1, 0.2, '#1030ff'], SirenBar: ['#ffffff', 0.1, 0.4] },
  pre: [
    { to: 'Glass', ax: 'x', sym: true, out: 0.45, poly: [[-0.565, 0.935], [-0.215, 1.297], [0.215, 1.325], [0.19, 0.965]] }, { to: 'Glass', ax: 'x', sym: true, out: 0.45, poly: [[0.32, 0.97], [0.345, 1.33], [0.83, 1.33], [1.005, 1.0]] }, { to: 'Glass', ax: 'x', sym: true, out: 0.45, poly: [[1.105, 1.01], [0.92, 1.33], [1.14, 1.33], [1.41, 1.09], [1.38, 1.03]] },
    { to: 'Glass', ax: 'y', poly: [[-0.68, -0.83], [0, -0.92], [0.68, -0.83], [0.53, -0.325], [0, -0.35], [-0.53, -0.325]], lo: 0.95, hi: 1.45 }, { to: 'Glass', ax: 'y', poly: [[-0.5, 1.25], [0.5, 1.25], [0.6, 1.76], [-0.6, 1.76]], lo: 1, hi: 1.45 },
    { to: 'HeadLight', ax: 'z', sym: true, poly: [[0.315, 0.59], [0.665, 0.59], [0.665, 0.74], [0.35, 0.742]], lo: -9, hi: -1.6 }, { to: 'TailLight', ax: 'z', sym: true, poly: [[0.345, 0.69], [0.77, 0.69], [0.77, 0.84], [0.345, 0.84]], lo: 1.7, hi: 9 },
  ].map((q) => ({ ...q, from: [paint] })),
  cut: {
    door: { poly: [[-0.76, 0.43], [-0.79, 0.62], [-0.77, 0.86], [-0.74, 0.92], [-0.62, 0.96], [-0.28, 1.31], [-0.22, 1.35], [0.245, 1.365], [0.235, 0.93], [0.215, 0.45]], outer: 0.5, not: ['Under'] },
    door2: { poly: [[0.215, 0.45], [0.235, 0.93], [0.245, 1.365], [0.86, 1.36], [1.075, 0.98], [1.12, 0.96], [1.12, 0.74], [1.03, 0.68], [0.95, 0.58], [0.9, 0.47]], outer: 0.5, not: ['Under'] },
    hood: { ax: 'y', poly: [[-0.68, -0.92], [-0.665, -1.6], [-0.62, -1.74], [0.62, -1.74], [0.665, -1.6], [0.68, -0.92], [0, -0.985]], lo: 0.77, hi: 1.02, only: [paint, 'Seam'] },
    trunk: { ax: 'z', poly: [[-0.64, 0.86], [0.64, 0.86], [0.62, 1.02], [0.52, 1.42], [-0.52, 1.42], [-0.62, 1.02]], lo: 1.24, hi: 2.2, slice: true, only: [paint, 'Glass', 'Trim', 'Seam'], hinge: [1.4, 1.24] },
    bump_F: { ax: 'x', poly: [[-2.2, 0.28], [-1.5, 0.24], [-1.5, 0.58], [-2.2, 0.575]], lo: -2, hi: 2, not: ['Under', 'HeadLight'] }, bump_R: { ax: 'x', poly: [[1.48, 0.42], [2.2, 0.42], [2.2, 0.685], [1.5, 0.675]], lo: -2, hi: 2, not: ['Under', 'TailLight'] },
    screen: { ax: 'y', poly: [[-0.72, -0.95], [0.72, -0.95], [0.58, -0.3], [-0.58, -0.3]], lo: 0.92, hi: 1.5, only: ['Glass'] },
  },
  seams: civil ? ['door', 'door2', 'hood', 'trunk'] : [],
  cabin: { x: 0.7, y: 0.3, z: [-0.78, 1.15], belt: 0.94, rows: [0.0], bench: [0.82], sx: 0.35, seat: 'Seat', back: 0.58 }, bay: { x: 0.6, y: 0.36, top: 0.72, z: [-1.65, -0.95] },
  plates: [[0, 0.493, 'F', 0.52, 0.122], [0, 0.753, 'R', 0.52, 0.125]], seat: [0.35, 0.5, 0.05], backSeat: [0.35, 0.5, -0.82], engine: [0, 0.75, 1.35], cap: [0.84, 0.8, -1.4],
});
export const CARS = {
  // BMW M5 F90 — модель владельца игры
  m5f90: {
    credit: 'BMW M5 F90 — модель владельца игры',
    at: { turn: 180 }, // исходник уже собран для игры и повёрнут носом в +Z
    role: (m, c, { node }) => (m === 'Plate' ? null : /cal/.test(node) ? 'Caliper' : m === 'Interior' && c[1] < 0.18 ? null : m),
    wheelNodes: (up) => up.map((n) => /^(wheel_[FR][LR])/.exec(n)?.[1]).find(Boolean),
    keep: { Paint: 0.8, Trim: 0.42, HeadLight: 0.5, Carbon: 0.5, Interior: 0.42, SeatAccent: 0.5, InteriorMetal: 0.4, Tire: 0.7, Rim: 0.65, Brake: 0.7, Mesh: 0.5, TailLens: 0.7, Glass: 0.8, Plastic: 0.7, Badge: 0.6 }, dam: 0.4,
    keepTex: { Badge: { size: 256 }, Badge2: { size: [128, 32], glow: false }, HeadLight: { size: 512, alpha: true } },
    look: { Rim: ['#17181a', 0.85, 0.28], HeadLight: ['#ffffff', 0.2, 0.15, '#b9bdc4'], Interior: ['#141415', 0, 0.8] },
    cut: {
      door: [{ poly: [[-0.9, 0.265], [-0.905, 0.86], [-0.84, 0.925], [-0.62, 1.09], [-0.42, 1.235], [-0.2, 1.33], [0.0, 1.375], [0.345, 1.385], [0.25, 0.985], [0.245, 0.29]], outer: 0.53, inner: 0.66, not: ['Carbon'] }, { poly: [[-0.8, 0.94], [-0.4, 0.94], [-0.4, 1.16], [-0.8, 1.16]], outer: 0.8, inner: 0.8 }],
      door2: { poly: [[0.245, 0.29], [0.25, 0.985], [0.345, 1.385], [0.75, 1.37], [1.05, 1.31], [1.37, 1.16], [1.38, 1.1], [1.3, 1.02], [1.02, 0.62], [0.87, 0.35], [0.8, 0.3]], outer: 0.42, inner: 0.66, not: ['Carbon'] },
      hood: { ax: 'y', poly: [[-0.78, -0.96], [-0.8, -1.5], [-0.76, -2.05], [-0.6, -2.3], [-0.3, -2.4], [0.3, -2.4], [0.6, -2.3], [0.76, -2.05], [0.8, -1.5], [0.78, -0.96]], lo: 0.72, hi: 1.02, only: ['Paint', 'Badge', 'Mesh', 'Trim', 'Plastic'] },
      trunk: { ax: 'z', poly: [[-0.62, 0.62], [0.62, 0.62], [0.66, 0.98], [0.64, 1.14], [-0.64, 1.14], [-0.66, 0.98]], lo: 1.93, hi: 2.6, only: ['Paint', 'Badge', 'Badge2', 'Trim', 'Plastic', 'Carbon'], hinge: [1.08, 1.95] },
      bump_F: { ax: 'x', poly: [[-2.6, 0.05], [-1.98, 0.05], [-1.98, 0.6], [-2.6, 0.62]], lo: -2, hi: 2, not: ['HeadLight', 'Tire', 'Rim', 'Interior'] },
      bump_R: { ax: 'x', poly: [[1.78, 0.05], [2.6, 0.05], [2.6, 0.6], [1.78, 0.6]], lo: -2, hi: 2, not: ['TailLight', 'TailLens', 'Tire', 'Rim', 'Interior'] },
      screen: { ax: 'y', poly: [[-0.75, -1.1], [0.75, -1.1], [0.62, -0.2], [-0.62, -0.2]], lo: 0.95, hi: 1.5, only: ['Glass'] },
    },
    floor: { x: 0.8, y: 0.2, z: [-1, 1.1] }, bay: { x: 0.72, y: 0.35, top: 0.7, z: [-2.2, -1.02] }, hold: { x: 0.6, y: 0.45, top: 0.72, z: [1.95, 2.3] },
    plates: [[0, 0.775, 2.388]], seat: [0.37, 0.5, 0.05], backSeat: [0.4, 0.52, -0.85], engine: [0, 0.75, 1.6], cap: [0.92, 0.85, -1.7],
  },

  // ---------- русские машины: модели с Sketchfab, лицензия CC BY 4.0, авторы указаны в credit ----------
  vaz2107: {
    credit: 'Lada 2107 by Aslan — CC BY 4.0', at: { turn: 90 },
    role: (m, c, { t }) => {
      const w = WH(c), k = { Material: 'Paint', Body: 'Paint', Mirror: 'Trim', Grill: 'Chrome', 'Grill.001': 'Chrome', Plastic: 'Plastic', Body2: 'Chrome', Bottom: 'Under', Bumper_1: 'Chrome', Bumper_2: 'Plastic', F_Glass_2: 'HeadLight', F_Turn_S: 'Turn', Rear_Glass: 'TailLight', Rep_Signal_1: 'Turn', Glass_2: 'Mirror', Radiator: 'Grille', 'Material.039': 'Trim', Logo_Lock: 'Badge', INTERIOR_1: 'Dash', Door_Plating: 'DoorTrim', Glass: 'Glass' }[m];
      if (/^KAMA/.test(m)) return { role: m === 'KAMA_1' ? 'Tire' : 'TireSide', wheel: w }; if (/^Disc/.test(m)) return { role: 'Rim', wheel: w }; if (/^(Brakes|Lock)/.test(m)) return { role: 'Caliper', wheel: w };
      if (m === 'Black_Mat') return c[1] < 0.42 && t.every((q) => q.p[1] < 0.62) ? 'Under' : 'Interior';
      return m === 'Glass' && Math.abs(c[0]) < 0.5 && c[1] < 0.95 && c[2] > -0.83 && c[2] < -0.7 ? null : k || null;
    },
    keep: { Paint: 0.62, Trim: 0.35, Chrome: 0.45, Plastic: 0.5, Under: 0.35, Interior: 0.4, DoorTrim: 0.6, Dash: 0.6, Rim: 0.09, Tire: 0.3, TireSide: 0.4, Caliper: 0.12, Badge: 0.5, TailLight: 0.6, HeadLight: 1, Turn: 0.5, Grille: 0.5 }, err: { Rim: 0.05, Tire: 0.04, Caliper: 0.08 }, dam: 0.6,
    keepTex: { TireSide: { size: 256 }, HeadLight: { size: 256 }, TailLight: { size: 256 }, Grille: { size: 256 }, Badge: { size: 256 }, Dash: { size: 512 }, DoorTrim: { size: 256 } },
    look: { TireSide: ['#b0b0b0', 0, 0.85], Rim: ['#8d9494', 0.7, 0.35], HeadLight: ['#ffffff', 0.2, 0.12, '#8a8a80'], TailLight: ['#ffffff', 0.1, 0.15, '#a06058'], Grille: ['#ffffff', 0.5, 0.35], Dash: ['#ffffff', 0, 0.7], DoorTrim: ['#ffffff', 0, 0.8], Caliper: ['#4a4b4d', 0.6, 0.5], Interior: ['#19191a', 0, 0.85] },
    cut: {
      door: [{ poly: [[-0.86, 0.345], [-0.885, 0.38], [-0.885, 0.9], [-0.87, 0.915], [-0.645, 1.22], [-0.55, 1.32], [-0.23, 1.34], [0.02, 1.345], [0.04, 0.92], [0.04, 0.355]], outer: 0.53, inner: 0.6 }, { poly: [[-0.9, 0.9], [-0.7, 0.9], [-0.7, 1.1], [-0.9, 1.1]], outer: 0.74, inner: 0.74 }],
      door2: { poly: [[0.04, 0.355], [0.04, 0.92], [0.02, 1.345], [0.65, 1.34], [0.7, 1.3], [0.94, 0.92], [0.92, 0.74], [0.88, 0.68], [0.78, 0.62], [0.68, 0.5], [0.6, 0.39], [0.56, 0.365]], outer: 0.53, inner: 0.6 },
      hood: { ax: 'y', poly: [[-0.7, -1.04], [-0.7, -1.95], [-0.66, -2.0], [0.66, -2.0], [0.7, -1.95], [0.7, -1.04], [0, -1.08]], lo: 0.77, hi: 1, only: ['Paint', 'Trim', 'Plastic'] },
      trunk: { ax: 'z', poly: [[-0.665, 0.8], [-0.29, 0.8], [-0.29, 0.6], [0.29, 0.6], [0.29, 0.8], [0.665, 0.8], [0.665, 1], [-0.665, 1]], lo: 1.335, hi: 2.3, slice: true, only: ['Paint', 'Chrome', 'Badge', 'Trim'], hinge: [0.9, 1.34] },
      bump_F: { ax: 'x', poly: [[-2.3, 0.3], [-1.8, 0.3], [-1.8, 0.54], [-2.3, 0.54]], lo: -2, hi: 2, only: ['Plastic', 'Chrome', 'Trim'] }, bump_R: { ax: 'x', poly: [[1.7, 0.3], [2.3, 0.3], [2.3, 0.54], [1.7, 0.54]], lo: -2, hi: 2, only: ['Plastic', 'Chrome', 'Trim'] },
      screen: { ax: 'y', poly: [[-0.69, -1.02], [0.69, -1.02], [0.69, -0.92], [0.6, -0.6], [-0.6, -0.6], [-0.69, -0.92]], lo: 0.9, hi: 1.5, only: ['Glass'] },
    },
    bay: { x: 0.62, y: 0.35, top: 0.7, z: [-1.85, -1.05] }, hold: { x: 0.6, y: 0.42, top: 0.7, z: [1.4, 1.9] },
    plates: [[0, 0.41, 'F'], [0, 0.71, 'R']], seat: [0.33, 0.47, 0.28], backSeat: [0.33, 0.47, -0.72], engine: [0, 0.72, 1.45], cap: [0.8, 0.75, -1.45],
  },
  vaz2109: LADA9({ credit: 'Lada 2109 by DeadLink — CC BY 4.0', paint: 'Paint', civil: true }),
  taxi2109: LADA9({ credit: 'Lada 2109 Taxi by DeadLink — CC BY 4.0', paint: 'Skin' }),
  dps2109: LADA9({ credit: 'Lada 2109 DPS by DeadLink — CC BY 4.0', paint: 'Skin' }),
  gaz3110: {
    credit: 'Volga GAZ-3110 by Royd45 — CC BY 4.0', at: { turn: 180, move: [0, 0.057, 0] },
    role: (m, c, { node }) => {
      const w = /Wheel(F|R)(L|R)/.exec(node);
      if (w) return { role: { WheelBody: 'Rim', Chrome: 'Chrome', Tire: 'Tire', BodyColor: 'Tire', Dark: 'Rim' }[m], wheel: `wheel_${w[1]}${w[2]}` };
      return { Dark: c[1] < 0.42 && Math.abs(c[0]) < 0.8 ? 'Under' : 'Seam', BodyColor: 'Paint', Chrome: 'Chrome', Mirror: 'Glass', Mirror2: 'Trim', Light2: 'Turn', Light: 'HeadLight', WheelBody: 'Chrome', Light3: 'TailLight', Plastick: 'Plastic' }[m];
    },
    look: { Rim: ['#a4a8ab', 0.8, 0.32], TailLight: ['#a01010', 0.2, 0.15, '#7a0c08'] }, dam: 1,
    cut: {
      door: [{ poly: [[-0.81, 0.317], [-0.84, 0.76], [-0.815, 0.945], [-0.775, 0.96], [-0.6, 1.11], [-0.41, 1.31], [-0.32, 1.345], [0.095, 1.362], [0.08, 0.96], [0.08, 0.337]], outer: 0.56, not: ['Interior', 'Under'] }, { poly: [[-0.76, 0.9], [-0.5, 0.9], [-0.5, 1.15], [-0.76, 1.15]], outer: 0.82 }],
      door2: { poly: [[0.08, 0.337], [0.08, 0.96], [0.095, 1.362], [0.5, 1.365], [0.65, 1.325], [0.8, 1.21], [0.95, 1.05], [0.965, 0.97], [0.965, 0.8], [0.93, 0.65], [0.78, 0.353]], outer: 0.56, not: ['Under'] },
      hood: { ax: 'y', poly: [[-0.73, -1.11], [-0.72, -2.0], [-0.7, -2.28], [0.7, -2.28], [0.72, -2.0], [0.73, -1.11], [0, -1.18]], lo: 0.8, hi: 1.08, slice: true, only: ['Paint', 'Seam'] },
      trunk: { ax: 'z', poly: [[-0.36, 0.67], [0.36, 0.67], [0.36, 0.885], [0.7, 0.885], [0.71, 1.1], [-0.71, 1.1], [-0.7, 0.885], [-0.36, 0.885]], lo: 1.48, hi: 2.45, slice: true, only: ['Paint', 'Seam', 'Plastic', 'Chrome'], hinge: [0.98, 1.48] },
      bump_F: { ax: 'x', poly: [[-2.6, 0.37], [-1.9, 0.37], [-1.9, 0.57], [-2.6, 0.57]], lo: -2, hi: 2, only: ['Plastic', 'Chrome'] }, bump_R: { ax: 'x', poly: [[1.9, 0.47], [2.6, 0.47], [2.6, 0.645], [1.9, 0.645]], lo: -2, hi: 2, only: ['Plastic', 'Chrome'] },
      screen: { ax: 'y', poly: [[-0.78, -1.02], [0.78, -1.02], [0.78, -0.85], [0.68, -0.45], [-0.68, -0.45], [-0.78, -0.85]], lo: 0.9, hi: 1.5, only: ['Glass'] },
    },
    cabin: { x: 0.76, y: 0.28, z: [-0.86, 1.05], belt: 0.94, rows: [0.0], bench: [0.76], sx: 0.38, seat: 'Seat' }, bay: { x: 0.66, y: 0.35, top: 0.78, z: [-2.1, -1.1] }, hold: { x: 0.62, y: 0.42, top: 0.8, z: [1.5, 2.2] },
    plates: [[0, 0.45, 'F'], [0, 0.77, 'R']], seat: [0.38, 0.52, 0.03], backSeat: [0.38, 0.52, -0.75], engine: [0, 0.8, 1.6], cap: [0.9, 0.8, -1.7],
  },
  vesta: {
    credit: 'Lada Vesta by kulonee — CC BY 4.0', at: { turn: 180 },
    role: (m, c, { node }) => {
      const w = /(F|B)(R|L)_Wheel/.exec(node); if (w) return { role: m === 'Rims' ? 'Rim' : 'Tire', wheel: `wheel_${w[1] === 'F' ? 'F' : 'R'}${w[2]}` };
      return { CarPaint: 'Paint', FrontLights: 'HeadLight', Window: 'Glass', Plastic: 'Trim', RearLights: 'TailLight', Rims: null }[m];
    },
    look: { Rim: ['#a9adb2', 0.8, 0.28], TailLight: ['#a01010', 0.2, 0.15, '#7a0c08'], HeadLight: ['#b4bac0', 0.4, 0.12, '#3a3a36'] }, seams: ['door', 'door2', 'hood', 'trunk', 'bump_F', 'bump_R'], dam: 1,
    cut: {
      door: { poly: [[-0.74, 0.27], [-0.8, 0.55], [-0.83, 0.8], [-0.885, 0.955], [-0.55, 1.17], [-0.34, 1.31], [-0.1, 1.41], [0.25, 1.42], [0.18, 1.0], [0.18, 0.27]], outer: 0.5 },
      door2: { poly: [[0.18, 0.27], [0.18, 1.0], [0.25, 1.42], [0.56, 1.42], [1.08, 1.33], [1.36, 1.21], [1.36, 1.03], [1.2, 0.85], [1.02, 0.72], [0.92, 0.5], [0.88, 0.27]], outer: 0.5 },
      hood: { ax: 'y', poly: [[-0.7, -1.12], [-0.68, -1.6], [-0.56, -1.95], [-0.42, -2.09], [0.42, -2.09], [0.56, -1.95], [0.68, -1.6], [0.7, -1.12], [0.35, -1.26], [0, -1.29], [-0.35, -1.26]], open: [2, 3, 4], lo: 0.76, hi: 1.05, slice: true, only: ['Paint', 'Seam'] },
      trunk: { ax: 'z', poly: [[-0.34, 0.74], [0.34, 0.74], [0.34, 0.98], [0.6, 0.98], [0.6, 1.2], [-0.6, 1.2], [-0.6, 0.98], [-0.34, 0.98]], lo: 1.78, hi: 2.4, slice: true, only: ['Paint', 'Seam'], hinge: [1.1, 1.78] },
      bump_F: { ax: 'x', poly: [[-2.4, 0.1], [-1.72, 0.1], [-1.72, 0.5], [-1.82, 0.6], [-2.4, 0.57]], lo: -2, hi: 2, not: ['HeadLight', 'Under'] }, bump_R: { ax: 'x', poly: [[1.74, 0.1], [2.4, 0.1], [2.4, 0.66], [1.9, 0.68], [1.74, 0.5]], lo: -2, hi: 2, not: ['TailLight', 'Under'] },
      screen: { ax: 'y', poly: [[-0.75, -1.3], [0.75, -1.3], [0.75, -1.0], [0.6, -0.3], [-0.6, -0.3], [-0.75, -1.0]], lo: 0.9, hi: 1.5, only: ['Glass'] },
    },
    inside: ({ block }) => { for (const s of [-1, 1]) { for (const z of [0.02, 1.02]) block('Seam', [s * 0.86, s * 0.895].sort((a, b) => a - b), [0.905, 0.93], [z - 0.09, z + 0.09]); block('Trim', [s * 0.8, s * 0.9].sort((a, b) => a - b), [0.98, 1.0], [-0.72, -0.66]); block('Paint', [s * 0.86, s * 1.03].sort((a, b) => a - b), [0.97, 1.1], [-0.78, -0.67], ([x, y, z]) => (z < -0.7 ? [s * 0.945 + (x - s * 0.945) * 0.62, 1.03 + (y - 1.03) * 0.6, z] : [x, y - (Math.abs(x) > 0.95 ? 0.008 : 0), z])); block('Mirror', [s * 0.875, s * 1.015].sort((a, b) => a - b), [0.985, 1.085], [-0.669, -0.665]); } block('Chrome', [-0.06, 0.06], [0.6, 0.71], [-2.185, -2.165]); block('Chrome', [-0.09, 0.09], [0.9, 0.96], [2.15, 2.165]); },
    cabin: { x: 0.74, y: 0.27, z: [-0.95, 1.0], belt: 0.98, rows: [-0.12], bench: [0.76], sx: 0.36, seat: 'Seat' }, bay: { x: 0.6, y: 0.35, top: 0.76, z: [-1.95, -1.12] }, hold: { x: 0.56, y: 0.45, top: 0.85, z: [1.45, 2.0] },
    plates: [[0, 0.43, 'F'], [0, 0.82, 'R']], seat: [0.36, 0.52, 0.17], backSeat: [0.36, 0.5, -0.72], engine: [0, 0.78, 1.6], cap: [0.88, 0.85, -1.6],
  },
  gazm1: {
    credit: 'GAZ M1 Emka by Q.SARDOR — CC BY 4.0', at: { turn: 180 }, comps: true,
    role: (m, c, { node, b, n }) => {
      const s = c[0] < 0 ? 'L' : 'R', door = (z) => `door_${z < 0.315 ? '' : 'R'}${s}`, cz = (b[2][0] + b[2][1]) / 2, big = (k, x) => b[k][1] - b[k][0] > x;
      if (m === 'HeadLight') return 'HeadLight';
      if (/^02_-_Default_1/.test(m)) return b.n === 622 ? { role: Math.hypot(c[1] - 0.4, c[2] - cz) > 0.245 ? 'Tire' : Math.hypot(c[1] - 0.4, c[2] - cz) < 0.1 ? 'Chrome' : 'Rim', wheel: WH(c) } : { role: b.n === 74 ? 'Chrome' : b.n === 412 || b.n === 458 ? 'Paint' : 'Trim', part: door(cz) };
      if (m === 'Glass') return Math.abs(cz) < 0.99 && !(b[0][0] < -0.3 && b[0][1] > 0.3) && Math.abs(c[0]) > 0.55 && cz < 0.99 ? { role: 'Glass', part: door(cz) } : 'Glass';
      if (b.n === 76 && b[1][0] > 1.1 && big(2, 0.8)) return { role: 'Paint', part: 'hood' }; if (b.n === 203) return 'Paint';
      if (b.n === 622) return Math.hypot(c[0], (c[1] - 0.87) * 0.947 - (c[2] - 1.99) * 0.32) > 0.245 ? 'Tire' : 'Rim'; // запаска
      if (b.n === 868 || b.n === 706) return 'Fender'; if (b.n === 137) return 'TailLight'; if (b.n === 212) return { role: 'Chrome', part: 'bump_F' }; if (b.n === 196) return { role: 'Chrome', part: 'bump_R' }; if (b.n === 154 || b.n === 94 || b.n === 170) return 'Chrome'; if (b.n === 488) return Math.abs(c[0]) < 0.2 && c[2] < -1.7 ? 'Mesh' : 'Paint';
      if (b.n === 92 || b.n === 86) return 'Seat'; if (b.n === 144 || b.n === 76 && b[1][0] > 1.1) return 'Trim'; if (b.n === 2617) return 'Paint'; if (b.n === 208 || b.n === 98) return 'Trim'; if (b.n === 128 && b[1][1] > 1.5) return 'Paint'; if (b.n === 62) return 'Chrome'; if (b.n === 67 || b.n === 68 && big(2, 1)) return 'Fender';
      if (b[1][1] < 0.72) return 'Under'; if (c[2] < -0.85 && c[2] > -1.85 && Math.abs(c[0]) < 0.42 && b[1][1] < 1.27) return 'Engine'; if (c[2] > -0.95 && c[2] < 1.7 && c[1] > 0.5 && b[1][1] < 1.6) return 'Interior'; return 'Fender';
    },
    keep: { Paint: 0.75, Fender: 0.7, Engine: 0.5, Under: 0.45, Chrome: 0.6, Trim: 0.6, Interior: 0.7, Tire: 0.7, Rim: 0.7 }, err: { Under: 0.05, Engine: 0.05 }, dam: 0.8, twoSided: ['Fender', 'Paint'],
    look: { Fender: ['#0b0b0c', 0.3, 0.18], Rim: ['#7d1a1a', 0.2, 0.35], HeadLight: ['#f4f2e6', 0.2, 0.1, '#5a5a50'], Seat: ['#4a3322', 0, 0.75], Interior: ['#2a2420', 0, 0.85] },
    plates: [[0, 0.5, 'F', 0.42, 0.1], [0.62, 0.72, 'R', 0.3, 0.1]], seat: [0.28, 0.88, -0.1], backSeat: [0.3, 0.88, -1.0], engine: [0, 1.0, 1.3], cap: [0.75, 1.0, -1.7],
  },
  paz3205: {
    credit: 'PAZ-32053 by morrrtu1o — CC BY 4.0', at: { turn: 180, scale: 1.565, move: [0, 1.556, 0] }, comps: true, matt: 1,
    role: (m, c, { b }) => (b.n === 400 || b.n === 176 ? { role: 'WheelT', wheel: WH(c) } : 'Paint'),
    keepTex: { Paint: { size: 1024, q: 78 }, WheelT: { size: 1024, q: 78 }, HeadLight: { size: 1024, q: 78 }, TailLight: { size: 1024, q: 78 }, Turn: { size: 1024, q: 78 } },
    look: { Paint: ['#ffffff', 0.05, 0.7], WheelT: ['#868686', 0, 0.9], HeadLight: ['#ffffff', 0.1, 0.3, '#8a8a80'], TailLight: ['#ffffff', 0.1, 0.3, '#8a5048'], Turn: ['#ffffff', 0.1, 0.3] },
    pre: [{ to: 'HeadLight', ax: 'z', sym: true, poly: OCT(0.78, 0.94, 0.13), lo: -9, hi: -3 }, { to: 'TailLight', ax: 'z', sym: true, poly: [[0.66, 0.97], [1.17, 0.97], [1.17, 1.11], [0.66, 1.11]], lo: 3, hi: 9 }],
    plates: [[0, 0.62, 'F'], [0, 0.72, 'R']], seat: [0.62, 1.05, 2.5], backSeat: [0.8, 1.05, 0.6], engine: [0, 1.1, 2.9], cap: [1.27, 0.9, -1.2],
  },
  gaz66: {
    credit: 'GAZ-66 by Ashkelon — CC BY 4.0', at: { turn: 180, scale: 0.0043, move: [-0.032, 0.07, 0] }, matt: 1,
    role: (m, c, { node }) => (/1001\.00\d/.test(node) ? { role: 'WheelT', wheel: WH(c) } : 'Paint'),
    keepTex: { Paint: { size: 1024, q: 82 }, WheelT: { size: 1024, q: 82 }, HeadLight: { size: 1024, q: 82 } },
    look: { Paint: ['#ffffff', 0.05, 0.75], WheelT: ['#7c7c7c', 0, 0.95], HeadLight: ['#ffffff', 0.1, 0.2, '#8a8a80'] },
    pre: [{ to: 'HeadLight', ax: 'z', sym: true, poly: OCT(0.71, 1.11, 0.11), lo: -9, hi: -2.2 }],
    plates: [[0, 0.86, 'F'], [0.52, 1.08, 'R']], seat: [0.5, 1.35, 1.55], backSeat: [0.6, 1.35, -0.6], engine: [0, 1.4, 1.7], cap: [1.05, 0.9, 0.3],
  },
};
