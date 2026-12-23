// Описания своих машин для build.mjs. Координаты — в осях модели: нос в −Z, левый борт в −X, земля y = 0, метры.
// role(материал, центр треугольника, {node, n, t}) → роль детали или null, если её не видно.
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
};
