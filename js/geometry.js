// Геометрия контуров. Ось Y направлена вверх.
// Контур: окружность {cx, cy, r} либо список вершин [{x, y, bulge}],
// bulge = tan(θ/4), θ — угол дуги до следующей вершины (плюс — против часовой).

export const EPS = 1e-9;
export const BULGE_90 = Math.tan(Math.PI / 8);

export const isCircle = (c) => !Array.isArray(c);

export const circle = (cx, cy, r) => ({ cx, cy, r });
export const V = (x, y, bulge = 0) => ({ x, y, bulge });

/** Многоугольник из пар [x, y] или [x, y, bulge]; одинаковые соседние вершины убираются. */
export function poly(pts) {
  const out = [];
  for (const q of pts) {
    const v = { x: q[0], y: q[1], bulge: q[2] || 0 };
    const last = out[out.length - 1];
    if (last && Math.hypot(last.x - v.x, last.y - v.y) < 1e-7) {
      if (Math.abs(v.bulge) > Math.abs(last.bulge)) last.bulge = v.bulge;
      continue;
    }
    out.push(v);
  }
  while (out.length > 1) {
    const a = out[0], b = out[out.length - 1];
    if (Math.hypot(a.x - b.x, a.y - b.y) >= 1e-7) break;
    if (Math.abs(a.bulge) > Math.abs(b.bulge)) b.bulge = a.bulge;
    out.shift();
  }
  return out;
}

export const rect = (x0, y0, x1, y1) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);

/** Прямоугольник со скруглёнными углами. */
export function roundRect(x0, y0, x1, y1, r) {
  const rr = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2));
  if (rr < 1e-9) return rect(x0, y0, x1, y1);
  const b = BULGE_90;
  return poly([
    [x0 + rr, y0], [x1 - rr, y0, b], [x1, y0 + rr], [x1, y1 - rr, b],
    [x1 - rr, y1], [x0 + rr, y1, b], [x0, y1 - rr], [x0, y0 + rr, b],
  ]);
}

/** Паз: полная длина l, ширина b, вдоль оси 'x' или 'y'. */
export function slot(cx, cy, l, b, dir = 'x') {
  const r = b / 2, s = Math.max(0, (l - b) / 2);
  if (s < 1e-9) return circle(cx, cy, r);
  if (dir === 'y') {
    return poly([[cx + r, cy - s], [cx + r, cy + s, 1], [cx - r, cy + s], [cx - r, cy - s, 1]]);
  }
  return poly([[cx - s, cy - r], [cx + s, cy - r, 1], [cx + s, cy + r], [cx - s, cy + r, 1]]);
}

// ---------- дуги ----------

/** Параметры дуги ребра i → i+1: центр, радиус, начальный угол, угол θ (со знаком). */
export function arcOf(p0, p1, bulge) {
  const theta = 4 * Math.atan(bulge);
  const dx = p1.x - p0.x, dy = p1.y - p0.y, c = Math.hypot(dx, dy);
  const r = c / (2 * Math.sin(Math.abs(theta) / 2));
  const h = (c / 2) / Math.tan(theta / 2);
  const cx = (p0.x + p1.x) / 2 - dy / c * h;
  const cy = (p0.y + p1.y) / 2 + dx / c * h;
  return { cx, cy, r, a0: Math.atan2(p0.y - cy, p0.x - cx), theta };
}

export const edgeLength = (p0, p1, bulge) => {
  const c = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  if (!bulge) return c;
  const theta = Math.abs(4 * Math.atan(bulge));
  return theta * c / (2 * Math.sin(theta / 2));
};

// ---------- площадь, длина ----------

export function contourArea(c) {
  if (isCircle(c)) return Math.PI * c.r * c.r;
  let s = 0;
  const n = c.length;
  for (let i = 0; i < n; i++) {
    const a = c[i], b = c[(i + 1) % n];
    s += a.x * b.y - b.x * a.y;
  }
  s /= 2;
  for (let i = 0; i < n; i++) {
    const a = c[i], b = c[(i + 1) % n];
    if (a.bulge) {
      const { r, theta } = arcOf(a, b, a.bulge);
      s += r * r / 2 * (theta - Math.sin(theta));
    }
  }
  return Math.abs(s);
}

export function contourLength(c) {
  if (isCircle(c)) return 2 * Math.PI * c.r;
  let s = 0;
  for (let i = 0; i < c.length; i++) s += edgeLength(c[i], c[(i + 1) % c.length], c[i].bulge);
  return s;
}

export function contourBBox(c) {
  if (isCircle(c)) return { x0: c.cx - c.r, y0: c.cy - c.r, x1: c.cx + c.r, y1: c.cy + c.r };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    add(a.x, a.y);
    if (a.bulge) {
      const arc = arcOf(a, b, a.bulge);
      const lo = Math.min(arc.a0, arc.a0 + arc.theta), hi = Math.max(arc.a0, arc.a0 + arc.theta);
      for (let k = Math.ceil(lo / (Math.PI / 2)); k * Math.PI / 2 <= hi + 1e-12; k++) {
        const t = k * Math.PI / 2;
        add(arc.cx + arc.r * Math.cos(t), arc.cy + arc.r * Math.sin(t));
      }
    }
  }
  return { x0, y0, x1, y1 };
}

export function unionBBox(boxes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1);
  }
  return { x0, y0, x1, y1 };
}

export const contours = (shape) => [shape.outer, ...(shape.holes || [])];

export function shapeBBox(shape) {
  return unionBBox(contours(shape).map(contourBBox));
}

export function shapeStats(shape) {
  const outer = contourArea(shape.outer);
  const holes = (shape.holes || []).reduce((s, h) => s + contourArea(h), 0);
  const cut = contours(shape).reduce((s, c) => s + contourLength(c), 0);
  return { area: outer - holes, cut, pierces: 1 + (shape.holes || []).length };
}

/** Масса, кг: площадь, мм² × S, мм × плотность, г/см³ × 1e-6. */
export const massKg = (area, S, density) => area * S * density * 1e-6;

// ---------- преобразования ----------

export function mapContour(c, f) {
  if (isCircle(c)) {
    const q = f(c.cx, c.cy);
    return { cx: q[0], cy: q[1], r: c.r };
  }
  return c.map((v) => { const q = f(v.x, v.y); return { x: q[0], y: q[1], bulge: v.bulge }; });
}

export function translateShape(shape, dx, dy) {
  const f = (x, y) => [x + dx, y + dy];
  return {
    ...shape,
    outer: mapContour(shape.outer, f),
    holes: (shape.holes || []).map((h) => mapContour(h, f)),
    bends: (shape.bends || []).map((b) => ({ ...b, x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy })),
  };
}

/** Сдвиг так, чтобы левый нижний угол габарита был в (0,0). */
export function normalizeShape(shape) {
  const b = shapeBBox(shape);
  return translateShape(shape, -b.x0, -b.y0);
}

// ---------- разбиение на отрезки ----------

function stepsFor(r, theta, tol) {
  if (r <= tol) return 1;
  const da = 2 * Math.acos(Math.max(-1, 1 - tol / r));
  return Math.max(1, Math.ceil(Math.abs(theta) / da));
}

/** Контур → список точек [{x,y}] с погрешностью не больше tol. */
export function flatten(c, tol = 0.02) {
  if (isCircle(c)) {
    const n = Math.max(12, stepsFor(c.r, 2 * Math.PI, tol));
    return Array.from({ length: n }, (_, i) => ({
      x: c.cx + c.r * Math.cos(2 * Math.PI * i / n),
      y: c.cy + c.r * Math.sin(2 * Math.PI * i / n),
    }));
  }
  const out = [];
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    out.push({ x: a.x, y: a.y });
    if (a.bulge) {
      const arc = arcOf(a, b, a.bulge);
      const n = stepsFor(arc.r, arc.theta, tol);
      for (let k = 1; k < n; k++) {
        const t = arc.a0 + arc.theta * k / n;
        out.push({ x: arc.cx + arc.r * Math.cos(t), y: arc.cy + arc.r * Math.sin(t) });
      }
    }
  }
  return out;
}

// ---------- расстояния ----------

export function pointSegDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function orient(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

export function segsCross(a, b, c, d) {
  const o1 = orient(a.x, a.y, b.x, b.y, c.x, c.y), o2 = orient(a.x, a.y, b.x, b.y, d.x, d.y);
  const o3 = orient(c.x, c.y, d.x, d.y, a.x, a.y), o4 = orient(c.x, c.y, d.x, d.y, b.x, b.y);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

export function segSegDist(a, b, c, d) {
  if (segsCross(a, b, c, d)) return 0;
  return Math.min(
    pointSegDist(a.x, a.y, c.x, c.y, d.x, d.y), pointSegDist(b.x, b.y, c.x, c.y, d.x, d.y),
    pointSegDist(c.x, c.y, a.x, a.y, b.x, b.y), pointSegDist(d.x, d.y, a.x, a.y, b.x, b.y),
  );
}

export function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

const boxGap = (a, b) => Math.hypot(
  Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));

function circleVsPts(c, pts) {
  let dmin = Infinity, dmax = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    dmin = Math.min(dmin, pointSegDist(c.cx, c.cy, a.x, a.y, b.x, b.y));
    dmax = Math.max(dmax, Math.hypot(a.x - c.cx, a.y - c.cy));
  }
  const inside = pointInPoly(c.cx, c.cy, pts);
  return { dmin, dmax, inside };
}

/**
 * Взаимное положение двух контуров.
 * kind: 'apart' (раздельно), 'a_in_b', 'b_in_a', 'cross' (пересекаются), 'touch' (касаются).
 * gap — расстояние между линиями контуров.
 */
export function relation(a, b, tol = 0.02) {
  const T = 1e-6;
  const done = (kind, gap) => ({ kind: Math.abs(gap) <= T && kind !== 'cross' ? 'touch' : kind, gap });
  if (isCircle(a) && isCircle(b)) {
    const d = Math.hypot(a.cx - b.cx, a.cy - b.cy);
    if (d + a.r <= b.r + T) return done('a_in_b', b.r - d - a.r);
    if (d + b.r <= a.r + T) return done('b_in_a', a.r - d - b.r);
    if (d >= a.r + b.r - T) return done('apart', d - a.r - b.r);
    return { kind: 'cross', gap: 0 };
  }
  if (isCircle(a) || isCircle(b)) {
    const swap = !isCircle(a);
    const c = swap ? b : a, pc = swap ? a : b;
    const pts = flatten(pc, tol);
    const { dmin, dmax, inside } = circleVsPts(c, pts);
    // круг внутри многоугольника
    if (inside && dmin >= c.r - T) return done(swap ? 'b_in_a' : 'a_in_b', dmin - c.r);
    // многоугольник внутри круга
    if (dmax <= c.r + T && !inside) return done(swap ? 'a_in_b' : 'b_in_a', c.r - dmax);
    if (!inside && dmin >= c.r - T) return done('apart', dmin - c.r);
    return { kind: 'cross', gap: 0 };
  }
  const pa = flatten(a, tol), pb = flatten(b, tol);
  const bb = contourBBox(b);
  let best = Infinity;
  for (let i = 0; i < pa.length; i++) {
    const a0 = pa[i], a1 = pa[(i + 1) % pa.length];
    const sa = { x0: Math.min(a0.x, a1.x), y0: Math.min(a0.y, a1.y), x1: Math.max(a0.x, a1.x), y1: Math.max(a0.y, a1.y) };
    if (boxGap(sa, bb) > best) continue;
    for (let j = 0; j < pb.length; j++) {
      const b0 = pb[j], b1 = pb[(j + 1) % pb.length];
      if (segsCross(a0, a1, b0, b1)) return { kind: 'cross', gap: 0 };
      best = Math.min(best, segSegDist(a0, a1, b0, b1));
    }
  }
  if (pointInPoly(pa[0].x, pa[0].y, pb)) return done('a_in_b', best);
  if (pointInPoly(pb[0].x, pb[0].y, pa)) return done('b_in_a', best);
  return done('apart', best);
}

/** Минимальное расстояние от контура до отрезка (для проверки гиба). */
export function contourSegDist(c, s, tol = 0.05) {
  const pts = flatten(c, tol);
  const A = { x: s.x1, y: s.y1 }, B = { x: s.x2, y: s.y2 };
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    best = Math.min(best, segSegDist(pts[i], pts[(i + 1) % pts.length], A, B));
  }
  return best;
}
