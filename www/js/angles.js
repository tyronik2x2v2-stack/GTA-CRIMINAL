// Углы для водителей трафика (ai.js) — отдельно от мира, чтобы ИИ можно было проверить без карты.

// на сколько радиан машине v (её курс — v.ry) повернуть, чтобы поехать к точке p (в пределах ±π)
export function aiAngle(v, p) { const w = Math.atan2(p.x - v.x, p.z - v.z), d = w - v.ry; return Math.atan2(Math.sin(d), Math.cos(d)); }

// на сколько радиан направление dir (в тех же единицах, что ry) отличается от курса ry (в пределах ±π)
export function aiDir(dir, ry) { return Math.atan2(Math.sin(dir - ry), Math.cos(dir - ry)); }
