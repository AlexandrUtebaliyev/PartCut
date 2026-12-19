// Сечение гнутых деталей: средняя линия листа утолщается до контура с дугами.
// Используется только для рисунка сечения рядом с развёрткой.
import { poly } from './geometry.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/**
 * pts — вершины средней линии [[x, y], ...], S — толщина, rc — радиус гиба по средней линии.
 * Возвращает замкнутый контур [{x, y, bulge}].
 */
export function thicken(pts, S, rc) {
  const n = pts.length;
  const u = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dy) || 1;
    u.push([dx / l, dy / l]);
  }
  const nrm = (v) => [-v[1], v[0]];
  const side = (d) => {
    const out = [];
    const n0 = nrm(u[0]);
    out.push([pts[0][0] + d * n0[0], pts[0][1] + d * n0[1], 0]);
    for (let i = 1; i < n - 1; i++) {
      const a = u[i - 1], b = u[i];
      const cross = a[0] * b[1] - a[1] * b[0], dot = clamp(a[0] * b[0] + a[1] * b[1], -1, 1);
      const phi = Math.acos(dot), turn = cross >= 0 ? 1 : -1;
      const t = rc * Math.tan(phi / 2);
      const na = nrm(a), nb = nrm(b);
      const t1 = [pts[i][0] - a[0] * t, pts[i][1] - a[1] * t];
      const t2 = [pts[i][0] + b[0] * t, pts[i][1] + b[1] * t];
      const radius = rc - d * turn;
      out.push([t1[0] + d * na[0], t1[1] + d * na[1], radius > 1e-9 ? turn * Math.tan(phi / 4) : 0]);
      out.push([t2[0] + d * nb[0], t2[1] + d * nb[1], 0]);
    }
    const nl = nrm(u[n - 2]), last = pts[n - 1];
    out.push([last[0] + d * nl[0], last[1] + d * nl[1], 0]);
    return out;
  };
  const left = side(S / 2);
  const right = side(-S / 2);
  const m = right.length;
  const rev = right.slice().reverse().map((v, j) => [v[0], v[1], j < m - 1 ? -right[m - 2 - j][2] : 0]);
  return poly([...left, ...rev]);
}
