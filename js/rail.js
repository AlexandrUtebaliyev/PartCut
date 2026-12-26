// Сечения рельсов: крановых по ГОСТ Р 53866-2010 (КР70, КР80, КР100, КР120, КР140) и железнодорожных Р50, Р65.
// Размеры — таблица 1 стандарта; форма построена по рисункам 1 и 2: головка с боковым уклоном 1:10 (КР70 — 10 %),
// шейка из дуг R_Б и R_A (КР70 — прямая с дугами), подошва с уклоном 1:4 (25 %).

const hyp = Math.hypot;

/**
 * Размеры из таблицы 1 ГОСТ Р 53866-2010, мм; area (см²), y1 (см, от подошвы до нейтральной оси) и mass (кг/м) — таблица 2.
 * dy — длина прямого участка шейки между дугами R_Б и R_A (в стандарте не задана): подобрана так, чтобы площадь и
 * положение центра тяжести контура совпали с таблицей 2 (КР80, КР100, КР120 — в пределах 0,05 %). Для КР140 при
 * S = 60 мм таблица 2 с прямым участком не сходится, поэтому дуги там сходятся в одной точке, расхождение площади 0,7 %.
 */
export const RAILS = {
  // Железнодорожные: размеры и радиусы по чертежам ГОСТ 7174-75 (Р50) и ГОСТ 8161-75 (Р65); h, b, b2 — высота, головка, подошва.
  // hd (глубина боковой грани головки) и yw (высота узкого места шейки) на чертеже читаются неоднозначно: подобраны так,
  // чтобы площадь и положение центра тяжести совпали со справочными (Р50: 65,99 см², 70,5 мм; Р65: 82,65 см², 81,3 мм).
  Р50: { kind: 'rr', h: 152, b: 72, b2: 132, H: 152, hb: 36, hd: 32, sl: 1 / 20, Rc: 500, rt: 15, rcb: 3, rf1: 12, Ru: 325, w0: 8, Rl: 350, rf2: 20, xe: 66, h2: 27, r1: 4, r2: 2, yw: 70, area: 65.99, y1: 7.05, mass: 51.67 },
  Р65: { kind: 'rr', h: 180, b: 75, b2: 150, H: 180, hb: 37.5, hd: 33, sl: 1 / 20, Rc: 500, rt: 15, rcb: 3, rf1: 25, Ru: 370, w0: 9, Rl: 400, rf2: 25, xe: 75, h2: 30, r1: 4, r2: 2, yw: 84, area: 82.65, y1: 8.13, mass: 64.72 },
  КР70: { b: 70, b1: 75.6, b2: 120, S1: 21, S2: 23, h: 120, h1: 28, h2: 24, h3: 37.45, h4: 9, R: 400, ra: 25, rb: 25, r: 6, r1: 6, r2: 1.5, area: 60.47, y1: 5.74, mass: 47.47 },
  КР80: { b: 80, b1: 87, b2: 130, S: 32, h: 130, h1: 35, h2: 26, h4: 9.75, R: 400, ra: 26, rb: 44, r: 8, r1: 6, r2: 1.5, dy: 12.3, area: 81.84, y1: 6.47, mass: 64.24 },
  КР100: { b: 100, b1: 108, b2: 150, S: 38, h: 150, h1: 40, h2: 30, h4: 11.25, R: 450, ra: 30, rb: 50, r: 8, r1: 8, r2: 2, dy: 13.63, area: 113.44, y1: 7.63, mass: 89.05 },
  КР120: { b: 120, b1: 129, b2: 170, S: 44, h: 170, h1: 45, h2: 35, h4: 13.75, R: 500, ra: 34, rb: 56, r: 8, r1: 8, r2: 2, dy: 14.92, area: 150.69, y1: 8.69, mass: 118.29 },
  КР140: { b: 140, b1: 150, b2: 170, S: 60, h: 170, h1: 50, h2: 40, h4: 18.75, R: 700, ra: 40, rb: 60, r: 10, r1: 10, r2: 3, dy: 0, area: 187.24, y1: 8.75, mass: 146.98 },
};

export const RAIL_TYPES = Object.keys(RAILS);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const unit = (a) => mul(a, 1 / hyp(a[0], a[1]));

/** Пересечение прямой (точка p, направление d) с окружностью (c, r): оба корня по возрастанию параметра. */
function lineCircle(p, d, c, r) {
  const u = unit(d), w = sub(p, c);
  const bq = w[0] * u[0] + w[1] * u[1], cq = w[0] * w[0] + w[1] * w[1] - r * r;
  const disc = bq * bq - cq;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  return [add(p, mul(u, -bq - sq)), add(p, mul(u, -bq + sq))];
}

/** Пересечение двух прямых. */
function lineLine(p1, d1, p2, d2) {
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den;
  return add(p1, mul(d1, t));
}

/** bulge дуги из s в e вокруг c; ccw — против часовой. */
function bulgeOf(c, s, e, ccw) {
  const a0 = Math.atan2(s[1] - c[1], s[0] - c[0]), a1 = Math.atan2(e[1] - c[1], e[0] - c[0]);
  let sw = a1 - a0;
  if (ccw) { while (sw <= 1e-12) sw += 2 * Math.PI; while (sw > 2 * Math.PI) sw -= 2 * Math.PI; }
  else { while (sw >= -1e-12) sw -= 2 * Math.PI; while (sw < -2 * Math.PI) sw += 2 * Math.PI; }
  return Math.tan(sw / 4);
}

/**
 * Скругление между двумя прямыми. Каждая прямая: точка p, направление d, единичная нормаль n в сторону центра.
 * Возвращает центр и точки касания.
 */
function fillet2(l1, l2, r) {
  const c = lineLine(add(l1.p, mul(l1.n, r)), l1.d, add(l2.p, mul(l2.n, r)), l2.d);
  return { c, t1: sub(c, mul(l1.n, r)), t2: sub(c, mul(l2.n, r)) };
}

/**
 * Контур сечения рельса: вершины [x, y, bulge] против часовой, ось Y вверх, x = 0 — ось симметрии, y = 0 — подошва.
 */
export function railOutline(type) {
  const g = RAILS[type];
  if (!g) throw new Error(`Неизвестный тип рельса ${type}`);
  if (g.kind === 'rr') return railroadOutline(g);
  const xe = g.b2 / 2, r = g.r;
  const C0 = [0, g.h - g.R];
  // боковая грань головки: от (b/2, h) до (b1/2, h - h1)
  const Pt = [g.b / 2, g.h], Pb = [g.b1 / 2, g.h - g.h1];
  const dL = unit(sub(Pb, Pt)), nOut = [-dL[1], dL[0]], nIn = mul(nOut, -1);
  const kind80 = g.S !== undefined;

  // верхнее скругление головки: касается дуги R изнутри и боковой грани
  const A = add(Pt, mul(nIn, r));
  const roots = lineCircle(A, dL, C0, g.R - r);
  const F1 = roots[0][1] > roots[1][1] ? roots[0] : roots[1];
  const T1 = add(C0, mul(sub(F1, C0), g.R / (g.R - r)));
  const T2 = add(F1, mul(nOut, r));

  const pts = []; // правая половина сверху вниз по часовой: [точка, bulge сегмента до следующей]
  pts.push([T1, bulgeOf(F1, T1, T2, false)]);

  let tail; // точка, с которой продолжается подошва
  let F; // линия верхней грани подошвы
  const dF = unit([1, -0.25]), nF = [0.25 / Math.sqrt(1.0625), 1 / Math.sqrt(1.0625)]; // нормаль вверх
  F = { p: [0, g.h2], d: dF, n: nF };

  if (kind80) {
    // шейка из двух дуг; их общая точка (S/2, ys) определяется касанием R_A с наклонной подошвой
    const cx = g.S / 2 + g.ra;
    const ys = g.h2 - cx / 4 + g.ra * Math.sqrt(17) / 4;
    const yb = ys + g.dy;
    const CA = [cx, ys], CB = [g.S / 2 + g.rb, yb];
    const L2 = add(Pt, mul(nIn, r));
    const roots2 = lineCircle(L2, dL, CB, r + g.rb);
    const F2 = roots2[0][1] > roots2[1][1] ? roots2[0] : roots2[1];
    const T3 = add(F2, mul(nOut, r));
    const T4 = add(F2, mul(sub(CB, F2), r / (r + g.rb)));
    const N = [g.S / 2, yb], N2 = [g.S / 2, ys];
    const T5 = sub(CA, mul([1 / Math.sqrt(17), 4 / Math.sqrt(17)], g.ra));
    pts.push([T2, 0]);
    pts.push([T3, bulgeOf(F2, T3, T4, false)]);
    pts.push([T4, bulgeOf(CB, T4, N, true)]);
    pts.push([N, 0]);
    pts.push([N2, bulgeOf(CA, N2, T5, true)]);
    tail = T5;
  } else {
    // КР70: головка снизу с уклоном 25 %, шейка — прямая с уклоном, скругления R_Б и R_A
    const dU = unit([1, 0.25]), nU = [-0.25 / Math.sqrt(1.0625), 1 / Math.sqrt(1.0625)]; // нормаль вверх (в тело головки)
    const U = { p: [0, g.h - g.h3], d: dU, n: nU };
    const yu = g.h - g.h3 + g.S2 / 8, yf = g.h2 - g.S1 / 8;
    const Wp = [g.S2 / 2, yu], Wq = [g.S1 / 2, yf];
    const dW = unit(sub(Wq, Wp)), nWout = [-dW[1], dW[0]]; // направление вниз; (−dy, dx) смотрит наружу (вправо)
    // скругление головки между боковой гранью и нижней гранью (внутри тела)
    const fh = fillet2({ p: Pt, d: dL, n: nIn }, { p: U.p, d: U.d, n: U.n }, r);
    // R_Б: центр снаружи тела — под U и справа от W
    const fb = fillet2({ p: U.p, d: U.d, n: mul(U.n, -1) }, { p: Wp, d: dW, n: nWout }, g.rb);
    // R_A: центр снаружи тела — над F и справа от W
    const fa = fillet2({ p: Wp, d: dW, n: nWout }, { p: F.p, d: F.d, n: F.n }, g.ra);
    pts.push([T2, 0]);
    pts.push([fh.t1, bulgeOf(fh.c, fh.t1, fh.t2, false)]);
    pts.push([fh.t2, 0]);
    pts.push([fb.t1, bulgeOf(fb.c, fb.t1, fb.t2, true)]);
    pts.push([fb.t2, 0]);
    pts.push([fa.t1, bulgeOf(fa.c, fa.t1, fa.t2, true)]);
    tail = fa.t2;
  }

  // подошва: наклонная грань, скругление r1, торец, скругление r2
  const cx3 = xe - g.r1;
  const F3 = [cx3, g.h2 - cx3 / 4 - g.r1 * Math.sqrt(17) / 4];
  const T6 = add(F3, mul(nF, g.r1)), T7 = [xe, F3[1]];
  pts.push([tail, 0]);
  pts.push([T6, bulgeOf(F3, T6, T7, false)]);
  pts.push([T7, 0]);
  const F4 = [xe - g.r2, g.r2];
  pts.push([[xe, g.r2], bulgeOf(F4, [xe, g.r2], [xe - g.r2, 0], false)]);
  pts.push([[xe - g.r2, 0], 0]);

  return mirrorClose(pts, C0, T1);
}


/** Правая половина (по часовой, сверху вниз, [точка, bulge]) → полный контур против часовой. */
function mirrorClose(pts, C0, T1) {
  // полный контур по часовой: правая половина, затем левая снизу вверх, затем дуга R через верх
  const cw = [];
  for (const [p, b] of pts) cw.push([p[0], p[1], b]);
  for (let i = pts.length - 1; i >= 0; i--) {
    const [p] = pts[i];
    const b = i > 0 ? pts[i - 1][1] : bulgeOf(C0, [-T1[0], T1[1]], T1, false);
    cw.push([-p[0], p[1], b]);
  }
  // против часовой: порядок вершин обратный, bulge меняет знак и сдвигается на сегмент назад
  const n = cw.length, ccw = [];
  for (let i = n - 1; i >= 0; i--) ccw.push([cw[i][0], cw[i][1], -cw[(i - 1 + n) % n][2]]);
  return ccw;
}

/**
 * Железнодорожный рельс (Р50, Р65): головка со скруглённым верхом, боковые грани уклоном 1:20, нижняя грань головки 1:4,
 * шейка из двух больших дуг (Ru сверху, Rl снизу) с узким местом w0 на высоте yw, подошва с уклоном 1:4.
 */
export function railroadOutline(g) {
  const C0 = [0, g.H - g.Rc], Pb = [g.hb, g.H - g.hd], Pt = [g.hb - g.hd * g.sl, g.H];
  const dL = unit(sub(Pb, Pt)), nOut = [-dL[1], dL[0]], nIn = mul(nOut, -1), rt = g.rt;
  const A = add(Pt, mul(nIn, rt)), roots = lineCircle(A, dL, C0, g.Rc - rt);
  const F1 = roots[0][1] > roots[1][1] ? roots[0] : roots[1];
  const T1 = add(C0, mul(sub(F1, C0), g.Rc / (g.Rc - rt))), T2 = add(F1, mul(nOut, rt));
  const sq = Math.sqrt(1.0625);
  const dU = unit([-1, -0.25]), nU = [-0.25 / sq, 1 / sq]; // нижняя грань головки, к оси вниз; нормаль в тело головки
  const fb = fillet2({ p: Pb, d: dL, n: nIn }, { p: Pb, d: dU, n: nU }, g.rcb);
  const CWu = [g.w0 + g.Ru, g.yw], CWl = [g.w0 + g.Rl, g.yw];
  // верхнее скругление: центр под нижней гранью головки, касание изнутри с дугой Ru
  const Au = sub(Pb, mul(nU, g.rf1)), ru = lineCircle(Au, mul(dU, -1), CWu, g.Ru - g.rf1);
  const Cf1 = ru[0][0] < ru[1][0] ? ru[0] : ru[1];
  const TU = add(Cf1, mul(nU, g.rf1)), TW = add(CWu, mul(sub(Cf1, CWu), g.Ru / (g.Ru - g.rf1)));
  const N = [g.w0, g.yw];
  // нижнее скругление: центр над наклонной гранью подошвы
  const nF = [0.25 / sq, 1 / sq], dF = unit([1, -0.25]);
  const Af = add([0, g.h2], mul(nF, g.rf2)), rl = lineCircle(Af, dF, CWl, g.Rl - g.rf2);
  const Cf2 = rl[0][0] < rl[1][0] ? rl[0] : rl[1];
  const TW2 = add(CWl, mul(sub(Cf2, CWl), g.Rl / (g.Rl - g.rf2))), TF = sub(Cf2, mul(nF, g.rf2));

  const xe = g.xe, cx3 = xe - g.r1;
  const F3 = [cx3, g.h2 - cx3 / 4 - g.r1 * sq]; // центр скругления кромки подошвы: на r1 под наклонной гранью
  const T6 = add(F3, mul(nF, g.r1)), T7 = [xe, F3[1]], F4 = [xe - g.r2, g.r2];
  const pts = [
    [T1, bulgeOf(F1, T1, T2, false)],
    [T2, 0],
    [fb.t1, bulgeOf(fb.c, fb.t1, fb.t2, false)],
    [fb.t2, 0],
    [TU, bulgeOf(Cf1, TU, TW, true)],
    [TW, bulgeOf(CWu, TW, N, true)],
    [N, bulgeOf(CWl, N, TW2, true)],
    [TW2, bulgeOf(Cf2, TW2, TF, true)],
    [TF, 0],
    [T6, bulgeOf(F3, T6, T7, false)],
    [T7, 0],
    [[xe, g.r2], bulgeOf(F4, [xe, g.r2], [xe - g.r2, 0], false)],
    [[xe - g.r2, 0], 0],
  ];
  return mirrorClose(pts, C0, T1);
}
