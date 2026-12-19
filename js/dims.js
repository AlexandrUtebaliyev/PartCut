// Эскиз SVG: контуры, размерные линии, выноски и буквы. Один код для всех деталей.
// Весь расчёт в пикселях экрана, поэтому буквы всегда одного кегля (16 px).
import {
  isCircle, shapeBBox, contourBBox, flatten, arcOf, rect, contours,
} from './geometry.js';

export const FS = 16;
const ARW = 9;
const LANE0 = 26;
const LANE = 26;
const PAD = 6;
const GAP = 28;
const HIT = 34;
export const COL = { line: '#0B5CAD', fill: '#D9E6F2', text: '#14212C', ext: '#5B6C79', bend: '#B34A00', focus: '#B34A00' };

const tw = (t) => Math.ceil(String(t).length * FS * 0.6) + 2;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const r2 = (x) => Math.round(x * 100) / 100;

const rectsHit = (a, b, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
const ptInRect = (p, r, pad = 0) => p.x > r.x0 - pad && p.x < r.x1 + pad && p.y > r.y0 - pad && p.y < r.y1 + pad;

function arrow(x, y, dx, dy, color) {
  const n = Math.hypot(dx, dy) || 1, u = dx / n, v = dy / n;
  return `<path d="M${r2(x)} ${r2(y)}L${r2(x - ARW * u - 3 * v)} ${r2(y - ARW * v + 3 * u)}L${r2(x - ARW * u + 3 * v)} ${r2(y - ARW * v - 3 * u)}z" fill="${color}"/>`;
}

/** Контур → путь SVG и точки для проверок наложения (в пикселях). */
function contourPath(c, X, Y, k) {
  if (isCircle(c)) {
    const cx = X(c.cx), cy = Y(c.cy), r = c.r * k;
    return `M${r2(cx - r)} ${r2(cy)}a${r2(r)} ${r2(r)} 0 1 0 ${r2(2 * r)} 0a${r2(r)} ${r2(r)} 0 1 0 ${r2(-2 * r)} 0z`;
  }
  let d = '';
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    d += (i ? 'L' : 'M') + `${r2(X(a.x))} ${r2(Y(a.y))}`;
    if (a.bulge) {
      const arc = arcOf(a, b, a.bulge), rr = arc.r * k;
      d += `A${r2(rr)} ${r2(rr)} 0 ${Math.abs(arc.theta) > Math.PI ? 1 : 0} ${a.bulge > 0 ? 0 : 1} ${r2(X(b.x))} ${r2(Y(b.y))}`;
    }
  }
  return d + 'z';
}

function contourPoints(c, X, Y, k) {
  const pts = flatten(c, Math.max(0.01, 0.6 / k));
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ax = X(a.x), ay = Y(a.y), bx = X(b.x), by = Y(b.y);
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 4));
    for (let s = 0; s < n; s++) out.push({ x: ax + (bx - ax) * s / n, y: ay + (by - ay) * s / n });
  }
  return out;
}

/** Расчёт одного вида при масштабе k (пикселей на мм). Начало координат — левый верхний угол габарита. */
function layoutView(view, k, focus) {
  const shape = view.shape;
  const box = shapeBBox(shape);
  const X = (x) => (x - box.x0) * k, Y = (y) => (box.y1 - y) * k;
  const w = (box.x1 - box.x0) * k, h = (box.y1 - box.y0) * k;
  const out = { id: view.id, w, h, svg: [], labels: [], lines: [], rects: [{ x0: 0, y0: 0, x1: w, y1: h }], pts: [] };
  const hot = (d) => d.f && d.f.some((f) => focus.includes(f));
  const colorOf = (d) => (hot(d) ? COL.focus : COL.text);
  const extColor = (d) => (hot(d) ? COL.focus : COL.ext);
  const cs = contours(shape);

  // контуры
  const path = cs.map((c) => contourPath(c, X, Y, k)).join('');
  out.svg.push(`<path d="${path}" fill="${COL.fill}" fill-rule="evenodd" stroke="${COL.line}" stroke-width="1.8" stroke-linejoin="round"/>`);
  cs.forEach((c) => out.pts.push(...contourPoints(c, X, Y, k)));

  // линии гиба
  const bends = shape.bends || [];
  bends.forEach((b, i) => {
    const x1 = X(b.x1), y1 = Y(b.y1), x2 = X(b.x2), y2 = Y(b.y2);
    out.svg.push(`<path d="M${r2(x1)} ${r2(y1)}L${r2(x2)} ${r2(y2)}" stroke="${COL.bend}" stroke-width="1.8" stroke-dasharray="${b.dir === 'down' ? '3 3' : '10 4'}" fill="none"/>`);
    if (view.bendLabels && !(shape.meta && shape.meta.boxLines)) {
      const len = Math.hypot(y2 - y1, x2 - x1), word = b.dir === 'down' ? 'вниз' : 'вверх';
      const next = bends[i + 1] ? Math.abs(X(bends[i + 1].x1) - x1) : Infinity, prev = bends[i - 1] ? Math.abs(x1 - X(bends[i - 1].x1)) : Infinity;
      const room = Math.min(next, prev, x1 + 1, w - x1 + 1);
      if (len > tw(word) + 16 && room > FS + 8 && x1 + FS + 6 < w) {
        const lw = tw(word), cy = (y1 + y2) / 2, lx = x1 + 3;
        out.svg.push(`<text transform="translate(${r2(lx + FS * 0.78)} ${r2(cy + lw / 2)}) rotate(-90)" font-size="${FS - 2}" font-weight="500" fill="${COL.bend}" class="lbl">${word}</text>`);
        out.labels.push({ text: word, x0: lx, y0: cy - lw / 2, x1: lx + FS, y1: cy + lw / 2, kind: 'bend' });
      }
    }
  });

  const dims = view.dims || [];
  const lanes = { bottom: [], top: [], left: [], right: [] };
  const items = [];

  // --- линейные размеры: раскладка по полосам ---
  const lins = dims.filter((d) => d.k === 'lin');
  for (const d of lins) {
    const A = { x: X(d.a[0]), y: Y(d.a[1]) }, B = { x: X(d.b[0]), y: Y(d.b[1]) };
    const lw = tw(d.label);
    if (d.side === 'in') {
      items.push({ d, A, B, lw, inside: true });
      continue;
    }
    const horiz = d.side === 'top' || d.side === 'bottom';
    const s0 = horiz ? Math.min(A.x, B.x) : Math.min(A.y, B.y), s1 = horiz ? Math.max(A.x, B.x) : Math.max(A.y, B.y);
    const mid = (s0 + s1) / 2, half = (horiz ? lw : FS) / 2;
    const small = s1 - s0 < 2 * ARW + 8;
    const lo = Math.min(small ? s0 - 14 : s0, mid - half) - PAD, hi = Math.max(small ? s1 + 14 : s1, mid + half) + PAD;
    items.push({ d, A, B, lw, horiz, s0, s1, mid, lo, hi, span: s1 - s0, small });
  }
  items.filter((it) => !it.inside).sort((a, b) => a.span - b.span).forEach((it) => {
    const list = lanes[it.d.side];
    let lane = 0;
    while (list.some((o) => o.lane === lane && o.lo < it.hi && it.lo < o.hi)) lane++;
    it.lane = lane;
    list.push(it);
  });
  const widest = { left: 0, right: 0 };
  ['left', 'right'].forEach((s) => lanes[s].forEach((it) => { widest[s] = Math.max(widest[s], it.lw); }));
  const laneCoord = (side, lane) => {
    if (side === 'bottom') return h + LANE0 + LANE * lane;
    if (side === 'top') return -LANE0 - LANE * lane;
    const step = LANE + widest[side] * 0.9;
    return side === 'left' ? -LANE0 - step * lane : w + LANE0 + step * lane;
  };

  const blockers = [];
  const addLabel = (text, rectv, d, extra = {}) => {
    out.labels.push({ text, ...rectv, kind: extra.kind || 'dim', f: d && d.f });
    out.rects.push(rectv);
  };
  const drawLabel = (d, text, rv, anchor, tx, ty) => {
    const hotc = colorOf(d);
    const f = (d.f || []).join(' ');
    out.svg.push(`<g class="dim" data-f="${esc(f)}">`
      + (f ? `<rect x="${r2((rv.x0 + rv.x1) / 2 - Math.max(HIT, rv.x1 - rv.x0) / 2)}" y="${r2((rv.y0 + rv.y1) / 2 - HIT / 2)}" width="${r2(Math.max(HIT, rv.x1 - rv.x0))}" height="${HIT}" fill="transparent"/>` : '')
      + `<text x="${r2(tx)}" y="${r2(ty)}" text-anchor="${anchor}" font-size="${FS}" font-weight="600" fill="${hotc}" class="lbl">${esc(text)}</text></g>`);
  };

  for (const it of items.filter((q) => !q.inside)) {
    const { d, A, B, horiz } = it, side = d.side, c = laneCoord(side, it.lane), col = colorOf(d);
    let p0, p1, ext = '';
    if (horiz) {
      const dirY = side === 'bottom' ? 1 : -1;
      p0 = { x: A.x, y: c }; p1 = { x: B.x, y: c };
      ext = `M${r2(A.x)} ${r2(A.y + dirY * 3)}V${r2(c + dirY * 6)}M${r2(B.x)} ${r2(B.y + dirY * 3)}V${r2(c + dirY * 6)}`;
    } else {
      const dirX = side === 'right' ? 1 : -1;
      p0 = { x: c, y: A.y }; p1 = { x: c, y: B.y };
      ext = `M${r2(A.x + dirX * 3)} ${r2(A.y)}H${r2(c + dirX * 6)}M${r2(B.x + dirX * 3)} ${r2(B.y)}H${r2(c + dirX * 6)}`;
    }
    const ux = Math.sign(p1.x - p0.x) || 0, uy = Math.sign(p1.y - p0.y) || 0;
    let line, arrows;
    if (it.small) {
      const t = 14;
      line = `M${r2(p0.x - ux * t)} ${r2(p0.y - uy * t)}L${r2(p0.x)} ${r2(p0.y)}M${r2(p1.x)} ${r2(p1.y)}L${r2(p1.x + ux * t)} ${r2(p1.y + uy * t)}`;
      arrows = arrow(p0.x, p0.y, ux, uy, col) + arrow(p1.x, p1.y, -ux, -uy, col);
    } else {
      line = `M${r2(p0.x)} ${r2(p0.y)}L${r2(p1.x)} ${r2(p1.y)}`;
      arrows = arrow(p0.x, p0.y, -ux, -uy, col) + arrow(p1.x, p1.y, ux, uy, col);
    }
    out.svg.push(`<path d="${ext}" stroke="${extColor(d)}" stroke-width="0.9" fill="none"/>`);
    out.svg.push(`<path d="${line}" stroke="${col}" stroke-width="1.2" fill="none"/>${arrows}`);
    const lx0 = Math.min(p0.x, p1.x) - (it.small && horiz ? 14 : 0), lx1 = Math.max(p0.x, p1.x) + (it.small && horiz ? 14 : 0);
    const ly0 = Math.min(p0.y, p1.y) - (it.small && !horiz ? 14 : 0), ly1 = Math.max(p0.y, p1.y) + (it.small && !horiz ? 14 : 0);
    blockers.push({ x0: lx0 - 1, y0: ly0 - 1, x1: lx1 + 1, y1: ly1 + 1 });
    out.rects.push({ x0: lx0, y0: ly0, x1: lx1, y1: ly1 }, { x0: Math.min(A.x, B.x), y0: Math.min(A.y, B.y), x1: Math.max(A.x, B.x), y1: Math.max(A.y, B.y) });
    let rv, anchor, tx, ty;
    if (horiz) {
      const top = side === 'bottom' ? c - 4 - FS : c - 4 - FS;
      rv = { x0: it.mid - it.lw / 2, x1: it.mid + it.lw / 2, y0: top, y1: top + FS };
      anchor = 'middle'; tx = it.mid; ty = top + FS * 0.82;
    } else if (side === 'right') {
      rv = { x0: c + 6, x1: c + 6 + it.lw, y0: it.mid - FS / 2, y1: it.mid + FS / 2 };
      anchor = 'start'; tx = c + 6; ty = it.mid + FS * 0.32;
    } else {
      rv = { x0: c - 6 - it.lw, x1: c - 6, y0: it.mid - FS / 2, y1: it.mid + FS / 2 };
      anchor = 'end'; tx = c - 6; ty = it.mid + FS * 0.32;
    }
    drawLabel(d, d.label, rv, anchor, tx, ty);
    addLabel(d.label, rv, d);
    blockers.push({ ...rv });
  }

  // --- угловой размер ---
  for (const d of dims.filter((q) => q.k === 'ang')) {
    const C = { x: X(d.c[0]), y: Y(d.c[1]) };
    const far = out.pts.reduce((m, p) => Math.max(m, Math.hypot(p.x - C.x, p.y - C.y)), 0);
    const rho = far + 26, col = colorOf(d);
    const P = (a, r) => ({ x: C.x + r * Math.cos(a), y: C.y - r * Math.sin(a) });
    const p0 = P(d.a0, rho), p1 = P(d.a1, rho), big = d.a1 - d.a0 > Math.PI ? 1 : 0;
    const t0 = { x: Math.sin(d.a0), y: Math.cos(d.a0) }, t1 = { x: -Math.sin(d.a1), y: -Math.cos(d.a1) };
    out.svg.push(`<path d="M${r2(P(d.a0, far).x)} ${r2(P(d.a0, far).y)}L${r2(P(d.a0, rho + 6).x)} ${r2(P(d.a0, rho + 6).y)}M${r2(P(d.a1, far).x)} ${r2(P(d.a1, far).y)}L${r2(P(d.a1, rho + 6).x)} ${r2(P(d.a1, rho + 6).y)}" stroke="${extColor(d)}" stroke-width="0.9" fill="none"/>`);
    out.svg.push(`<path d="M${r2(p0.x)} ${r2(p0.y)}A${r2(rho)} ${r2(rho)} 0 ${big} 0 ${r2(p1.x)} ${r2(p1.y)}" stroke="${col}" stroke-width="1.2" fill="none"/>${arrow(p0.x, p0.y, t0.x, t0.y, col)}${arrow(p1.x, p1.y, t1.x, t1.y, col)}`);
    const m = (d.a0 + d.a1) / 2, lw = tw(d.label), rr = rho + 8 + (Math.abs(Math.cos(m)) * lw + Math.abs(Math.sin(m)) * FS) / 2;
    const cp = P(m, rr), rv = { x0: cp.x - lw / 2, x1: cp.x + lw / 2, y0: cp.y - FS / 2, y1: cp.y + FS / 2 };
    drawLabel(d, d.label, rv, 'middle', cp.x, rv.y0 + FS * 0.82);
    addLabel(d.label, rv, d);
    blockers.push({ ...rv });
    for (let a = d.a0; a <= d.a1 + 1e-9; a += 0.1) { const q = P(a, rho); out.rects.push({ x0: q.x, y0: q.y, x1: q.x, y1: q.y }); }
  }

  // --- выноски ---
  const leaders = dims.filter((d) => d.k === 'lead');
  // размеры «внутри», которым не хватило места, превращаются в выноски
  const inner = [];
  for (const it of items.filter((q) => q.inside)) {
    const { d, A, B, lw } = it;
    const span = Math.abs(B.x - A.x), mid = (A.x + B.x) / 2, y = A.y;
    const rv = { x0: mid - lw / 2, x1: mid + lw / 2, y0: y - 4 - FS, y1: y - 4 };
    const crowded = span < lw + 24 || out.pts.some((p) => ptInRect(p, rv, 3)) || blockers.some((b) => rectsHit(b, rv, 2))
      || out.labels.some((l) => rectsHit(l, rv, 2));
    if (crowded) {
      leaders.push({ k: 'lead', label: d.label, at: [d.b[0], d.b[1]], dir: [0.8, 0.6], f: d.f });
      continue;
    }
    const col = colorOf(d), ux = Math.sign(B.x - A.x) || 1;
    out.svg.push(`<path d="M${r2(A.x)} ${r2(y)}L${r2(B.x)} ${r2(y)}" stroke="${col}" stroke-width="1.2" fill="none"/>${arrow(A.x, y, -ux, 0, col)}${arrow(B.x, y, ux, 0, col)}`);
    drawLabel(d, d.label, rv, 'middle', mid, rv.y0 + FS * 0.82);
    addLabel(d.label, rv, d);
    blockers.push({ x0: A.x, y0: y - 1, x1: B.x, y1: y + 1 }, rv);
    inner.push(it);
  }

  const placeLabel = (E, u, lw) => {
    if (u.x > 0.35) return { x0: E.x + 4, x1: E.x + 4 + lw, y0: E.y - FS / 2, y1: E.y + FS / 2, anchor: 'start', tx: E.x + 4, ty: E.y + FS * 0.32 };
    if (u.x < -0.35) return { x0: E.x - 4 - lw, x1: E.x - 4, y0: E.y - FS / 2, y1: E.y + FS / 2, anchor: 'end', tx: E.x - 4, ty: E.y + FS * 0.32 };
    const up = u.y < 0, y0 = up ? E.y - 4 - FS : E.y + 4;
    return { x0: E.x - lw / 2, x1: E.x + lw / 2, y0, y1: y0 + FS, anchor: 'middle', tx: E.x, ty: y0 + FS * 0.82 };
  };
  const collides = (rv) => out.pts.some((p) => ptInRect(p, rv, 3)) || blockers.some((b) => rectsHit(b, rv, 2));

  for (const d of leaders) {
    const A = { x: X(d.at[0]), y: Y(d.at[1]) };
    let ux = d.dir[0], uy = -d.dir[1];
    const n0 = Math.hypot(ux, uy) || 1;
    ux /= n0; uy /= n0;
    const lw = tw(d.label);
    let best = null;
    const turns = [0, 0.35, -0.35, 0.7, -0.7];
    for (const turn of turns) {
      const cs2 = Math.cos(turn), sn = Math.sin(turn);
      const vx = ux * cs2 - uy * sn, vy = ux * sn + uy * cs2;
      for (let len = 26; len <= 180; len += 8) {
        const E = { x: A.x + vx * len, y: A.y + vy * len };
        const rv = placeLabel(E, { x: vx, y: vy }, lw);
        if (!collides(rv)) { best = { E, rv, vx, vy }; break; }
      }
      if (best) break;
    }
    if (!best) {
      const E = { x: A.x + ux * 40, y: A.y + uy * 40 };
      best = { E, rv: placeLabel(E, { x: ux, y: uy }, lw), vx: ux, vy: uy };
    }
    const col = colorOf(d), { E, rv } = best;
    out.svg.push(`<path d="M${r2(A.x)} ${r2(A.y)}L${r2(E.x)} ${r2(E.y)}" stroke="${col}" stroke-width="1.2" fill="none"/>${arrow(A.x, A.y, -best.vx, -best.vy, col)}`);
    drawLabel(d, d.label, rv, rv.anchor, rv.tx, rv.ty);
    addLabel(d.label, { x0: rv.x0, x1: rv.x1, y0: rv.y0, y1: rv.y1 }, d);
    out.rects.push({ x0: Math.min(A.x, E.x), y0: Math.min(A.y, E.y), x1: Math.max(A.x, E.x), y1: Math.max(A.y, E.y) });
    blockers.push({ x0: rv.x0, y0: rv.y0, x1: rv.x1, y1: rv.y1 });
  }

  // габарит вида, включая выносные линии и буквы
  const ex = out.rects.reduce((m, q) => ({
    x0: Math.min(m.x0, q.x0), y0: Math.min(m.y0, q.y0), x1: Math.max(m.x1, q.x1), y1: Math.max(m.y1, q.y1),
  }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  if (view.title) {
    const lw = tw(view.title), y1 = ex.y0 - 6;
    out.title = { x0: w / 2 - lw / 2, x1: w / 2 + lw / 2, y0: y1 - FS, y1 };
    ex.x0 = Math.min(ex.x0, out.title.x0); ex.x1 = Math.max(ex.x1, out.title.x1); ex.y0 = out.title.y0 - 2;
  }
  out.ext = ex;
  return out;
}

/** Собирает виды в один SVG нужной ширины. model: { views, focus }. */
export function layoutSketch(model, opts) {
  const W = opts.width - 12, H = opts.height - 12, focus = model.focus || [];
  const base = model.views.map((v) => ({ ...v, box: shapeBBox(v.shape) }));
  const bw = (v) => Math.max(1, v.box.x1 - v.box.x0), bh = (v) => Math.max(1, v.box.y1 - v.box.y0);
  const titleH = base.some((v) => v.title) ? FS + 8 : 0;
  const n = base.filter((v) => !v.stripOf).length;
  const ks = base.map((v) => (v.stripOf ? 0 : Math.max(0.05, Math.min((H - 110 - titleH) / bh(v), (W * 0.9 / n - 110) / bw(v)))));

  const build = () => {
    const views = base.map((v) => {
      if (!v.stripOf) return v;
      const main = base[v.stripOf.index], km = ks[v.stripOf.index];
      const sw = Math.max(6, Math.min(30, v.stripOf.S * km)) / km;
      return {
        ...v, kFixed: km, shape: { outer: rect(0, 0, sw, bh(main)), holes: [], bends: [] },
        dims: [{ k: 'lin', label: 'S', a: [0, 0], b: [sw, 0], side: 'bottom', f: ['S'] }],
      };
    });
    const laid = views.map((v, i) => layoutView(v, v.stripOf ? v.kFixed : ks[i], focus));
    let x = 0, y0 = Infinity, y1 = -Infinity;
    laid.forEach((l) => {
      l.dx = x - l.ext.x0;
      l.dy = -l.h / 2;
      x += l.ext.x1 - l.ext.x0 + GAP;
      y0 = Math.min(y0, l.dy + l.ext.y0); y1 = Math.max(y1, l.dy + l.ext.y1);
    });
    return { laid, wTot: x - GAP, hTot: y1 - y0, y0, y1 };
  };

  let res = build();
  for (let it = 0; it < 120; it++) {
    const overW = res.wTot > W, overH = res.hTot > H;
    if (!overW && !overH) break;
    const f = Math.max(0.5, Math.min(overW ? W / res.wTot : 1, overH ? H / res.hTot : 1) * 0.97);
    if (overW && res.laid.length > 1) {
      const widths = res.laid.map((l, i) => (base[i].stripOf ? -1 : l.ext.x1 - l.ext.x0));
      const wi = widths.indexOf(Math.max(...widths));
      ks[wi] *= f;
      if (overH) ks.forEach((_, i) => { if (i !== wi) ks[i] *= Math.max(f, 0.9); });
    } else ks.forEach((_, i) => { ks[i] *= f; });
    res = build();
  }

  // увеличиваем масштаб, пока всё помещается
  const fits = (r) => r.wTot <= W && r.hTot <= H;
  if (fits(res)) {
    const k0 = ks.slice();
    let lo = 1, hi = 3;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      k0.forEach((k, j) => { ks[j] = k * mid; });
      if (fits(build())) lo = mid; else hi = mid;
    }
    k0.forEach((k, j) => { ks[j] = k * lo; });
    res = build();
  }

  const pad = 6, labels = [], parts = [], pts = [];
  res.laid.forEach((l, i) => {
    parts.push(`<g transform="translate(${r2(l.dx)} ${r2(l.dy)})">${l.svg.join('')}`
      + (l.title ? `<text x="${r2(l.w / 2)}" y="${r2(l.title.y0 + FS * 0.82)}" text-anchor="middle" font-size="${FS - 2}" fill="#4A5A67" class="cap">${esc(base[i].title)}</text>` : '')
      + '</g>');
    const shift = (q) => ({ ...q, x0: q.x0 + l.dx, x1: q.x1 + l.dx, y0: q.y0 + l.dy, y1: q.y1 + l.dy, view: base[i].id });
    l.labels.forEach((q) => labels.push(shift(q)));
    if (l.title) labels.push(shift({ text: base[i].title, ...l.title, kind: 'title' }));
    l.pts.forEach((p) => pts.push({ x: p.x + l.dx, y: p.y + l.dy }));
  });
  const y0 = res.y0 - pad;
  const width = Math.ceil(res.wTot + 2 * pad), height = Math.ceil(res.hTot + 2 * pad);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${r2(y0)} ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(opts.label || 'Эскиз детали')}" class="sketch">${parts.join('')}</svg>`;
  return { svg, width, height, labels, pts, viewBox: { x0: -pad, y0, x1: -pad + width, y1: y0 + height }, ks };
}

/** Готовая модель эскиза для детали. res — результат evaluate(). */
export function sketchModel(part, p, res, focus = []) {
  const ctx = res.ctx;
  const dims = part.dims(p, ctx);
  if (part.section) {
    const sec = part.section(p, ctx);
    return {
      focus,
      views: [
        { id: 'section', title: 'Профиль', shape: sec.shape, dims: sec.dims },
        { id: 'unfold', title: 'Развёртка', shape: res.shape, dims: dims.filter((d) => d.view === 'unfold'), bendLabels: true },
      ],
    };
  }
  if (part.category === 'bend') {
    return { focus, views: [{ id: 'unfold', title: 'Развёртка', shape: res.shape, dims, bendLabels: true }] };
  }
  return {
    focus,
    views: [
      { id: 'main', shape: res.shape, dims },
      { id: 'side', shape: res.shape, dims: [{ k: 'lin', label: 'S', a: [0, 0], b: [0, 0], side: 'bottom', f: ['S'], stripS: true }], stripOf: { index: 0, S: p.S } },
    ],
  };
}

/** Контур для карточек каталога: только заливка и линия, без букв. */
export function thumbPath(shape, W = 120, H = 84, margin = 6) {
  const box = shapeBBox(shape);
  const bw = Math.max(1e-6, box.x1 - box.x0), bh = Math.max(1e-6, box.y1 - box.y0);
  const k = Math.min((W - 2 * margin) / bw, (H - 2 * margin) / bh);
  const ox = (W - bw * k) / 2, oy = (H - bh * k) / 2;
  const X = (x) => ox + (x - box.x0) * k, Y = (y) => oy + (box.y1 - y) * k;
  return contours(shape).map((c) => contourPath(c, X, Y, k)).join('');
}

export { contourBBox };
