// Описание всех деталей: параметры, build() — единственный источник геометрии,
// dims() — описание размеров для эскиза (рисует js/dims.js).
import {
  circle, poly, rect, roundRect, slot, BULGE_90,
} from './geometry.js';
import {
  bendDeduction, unfoldAngle, unfoldChannel, unfoldZ, unfoldHat, unfoldBox,
} from './bend.js';
import { thicken } from './profile.js';
import { RAILS, RAIL_TYPES, railOutline } from './rail.js';
import { PROFILE_KINDS, profileOutline } from './profiles.js';

export const CATEGORIES = [
  { id: 'all', name: 'Все' },
  { id: 'round', name: 'Круглые' },
  { id: 'plate', name: 'Плиты' },
  { id: 'gusset', name: 'Косынки' },
  { id: 'bend', name: 'Гибка' },
  { id: 'rail', name: 'Рельсы' },
  { id: 'profile', name: 'Профили' },
];

const rad = (d) => d * Math.PI / 180;
const f1 = (x) => String(Math.round(x * 100) / 100).replace('.', ',');

// ---------- помощники для параметров и размеров ----------

const prm = (id, label, def, min, max, step = 1, extra = {}) => ({ id, label, def, min, max, step, ...extra });
const cnt = (id, label, def, min, max) => prm(id, label, def, min, max, 1, { int: true });
const S_FLAT = prm('S', 'Толщина S, мм', 10, 1, 60, 1);
const sThin = (def) => prm('S', 'Толщина S, мм', def, 1, 12, 1);

const lin = (label, a, b, side, f) => ({ k: 'lin', label, a, b, side, f: f || [label] });
const lead = (label, at, dir, f) => ({ k: 'lead', label, at, dir, f: f || [label] });
const ang = (label, c, a0, a1, f) => ({ k: 'ang', label, c, a0, a1, f: f || [label] });
const onCircle = (c, u) => [c.cx + c.r * u[0], c.cy + c.r * u[1]];
const unit = (a) => [Math.cos(a), Math.sin(a)];
const SQ2 = Math.SQRT1_2;

function ringHoles(n, Rc, h, cx = 0, cy = 0) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) * 2 * Math.PI / n;
    return circle(cx + Rc * Math.cos(t), cy + Rc * Math.sin(t), h / 2);
  });
}

/** Скругление углов сектора кольца: точки касания на радиальных линиях (xo, xi) и углы касания на дугах (fo, fi). */
function sectorFillet(p) {
  const rc = p.rc, a = rad(p.al);
  if (!Number.isFinite(rc) || !Number.isFinite(p.R) || !Number.isFinite(p.r) || !Number.isFinite(a)) return null;
  if (!(rc > 0)) return null;
  const ko = (p.R - rc) ** 2 - rc * rc, ki = (p.r + rc) ** 2 - rc * rc;
  if (ko <= 0 || ki <= 0) return { bad: true };
  const xo = Math.sqrt(ko), xi = Math.sqrt(ki), fo = Math.atan2(rc, xo), fi = Math.atan2(rc, xi);
  return { xo, xi, fo, fi, bad: xo <= xi + 1e-6 || a - 2 * fo <= 1e-6 || a - 2 * fi <= 1e-6 };
}

function corners(A, B, a, b, h) {
  return [[a, b], [A - a, b], [A - a, B - b], [a, B - b]].map(([x, y]) => circle(x, y, h / 2));
}

/** Деталь «сечение прокатного профиля»: выбор типоразмера, контур из js/profiles.js. */
function profilePart(kind, o) {
  const K = PROFILE_KINDS[kind];
  const names = Object.keys(K.table);
  return {
    id: o.id, name: o.name, category: 'profile', info: o.info, file: o.file, fileKeys: ['type'],
    params: [
      prm('type', o.label, o.def, 0, 0, 0, { type: 'enum', options: names.map((n) => ({ v: n, t: `${o.prefix}${n}` })) }),
      S_FLAT,
    ],
    build: (p) => ({ outer: poly(profileOutline(kind, p.type)), holes: [], bends: [] }),
    dims: (p) => {
      const g = K.table[p.type], h = g.h || g.b;
      return kind === 'angle'
        ? [lin('b', [0, 0], [g.b, 0], 'bottom', []), lin('t', [g.b, 0], [g.b, g.t], 'right', [])]
        : [lin('h', [g.b, 0], [g.b, h], 'right', []), lin('b', [0, 0], [g.b, 0], 'bottom', [])];
    },
    size: (p) => {
      const g = K.table[p.type];
      return kind === 'angle'
        ? `${o.prefix}${g.name}, R${f1(g.R)} r${f1(g.r)}, ${f1(g.mass)} кг/м`
        : `${o.prefix}${g.name}: h${f1(g.h)} b${f1(g.b)} s${f1(g.s)} t${f1(g.t)}, ${f1(g.mass)} кг/м`;
    },
  };
}

/** Размеры плиты 6/7/8: A снизу, B слева, a сверху, b справа. */
function plateDims(p) {
  return [
    lin('A', [0, 0], [p.A, 0], 'bottom'),
    lin('B', [0, 0], [0, p.B], 'left'),
    lin('a', [0, p.B], [p.a, p.B - p.b], 'top'),
    lin('b', [p.A, 0], [p.A - p.a, p.b], 'right'),
  ];
}

// ---------- гнутые детали ----------

function bendCtx(p, ctx) {
  const S = p.S, R = ctx.R, K = ctx.K;
  return { S, R, K, bd: bendDeduction(R, S, K) };
}

/** Заготовка-полоса: ширина W по X, длина L по Y, линии гиба по X. */
function strip(W, L, lines) {
  return {
    outer: rect(0, 0, W, L),
    holes: [],
    bends: lines.map((l) => ({ x1: l.pos, y1: 0, x2: l.pos, y2: L, dir: l.dir })),
  };
}

// view — вид, к которому относится размер (для гнутых: section, unfold)
const tag = (d, view) => ({ ...d, view });

function checkSpans(p, ctx, { flanges = [], spans = [], hat }) {
  const out = [];
  const { S } = p, R = ctx.R, c = ctx.coef;
  for (const [id, v] of flanges) {
    if (v <= R + S) out.push({ level: 'error', msg: `Полка ${id} ${f1(v)} мм не больше R + S = ${f1(R + S)} мм` });
  }
  for (const [id, v] of spans) {
    if (v <= 2 * (R + S)) out.push({ level: 'error', msg: `Участок ${id} ${f1(v)} мм между гибами не больше 2·(R + S) = ${f1(2 * (R + S))} мм` });
  }
  for (const [id, v] of flanges) {
    if (v > R + S && v < c.flange * S) {
      out.push({ level: 'warn', msg: `Полка ${id} ${f1(v)} мм короче ${f1(c.flange)}·S = ${f1(c.flange * S)} мм. Проверьте по своей матрице` });
    }
  }
  if (hat) {
    const [id, v] = hat;
    if (v > 2 * (R + S) && v < c.close * S) {
      out.push({ level: 'warn', msg: `Размер ${id} ${f1(v)} мм меньше ${f1(c.close)}·S = ${f1(c.close * S)} мм. Близкие гибы в разные стороны, проверьте по своему инструменту` });
    }
  }
  return out;
}

// ---------- детали ----------

export const PARTS = [
  // ===== Круглые =====
  {
    id: 'flange', name: 'Фланец круглый', category: 'round', info: 'D, d, отверстия', file: 'Фланец', fileKeys: ['D'],
    params: [
      prm('D', 'Наружный D, мм', 200, 30, 1500, 10), prm('d', 'Внутренний d, мм', 110, 10, 1400, 5),
      prm('P', 'Диаметр центров P, мм', 160, 20, 1450, 5), cnt('n', 'Отверстий n, шт.', 8, 0, 48),
      prm('h', 'Ø отверстий h, мм', 18, 2, 100, 1), S_FLAT,
    ],
    hidden: (p) => (p.n ? [] : ['P', 'h']),
    build: (p) => ({
      outer: circle(0, 0, p.D / 2),
      holes: [circle(0, 0, p.d / 2), ...(p.n > 0 ? ringHoles(p.n, p.P / 2, p.h) : [])],
      bends: [],
    }),
    dims: (p) => {
      const out = [lin('D', [-p.D / 2, 0], [p.D / 2, 0], 'bottom'), lin('d', [-p.d / 2, 0], [p.d / 2, 0], 'in')];
      if (p.n > 0) {
        out.push(lin('P', [-p.P / 2, 0], [p.P / 2, 0], 'top'));
        const t = Math.PI / p.n, c = circle(p.P / 2 * Math.cos(t), p.P / 2 * Math.sin(t), p.h / 2);
        out.push(lead('n×h', onCircle(c, unit(t)), unit(t), ['n', 'h']));
      }
      return out;
    },
    size: (p) => `Ø${f1(p.D)} / Ø${f1(p.d)}` + (p.n > 0 ? `, ${p.n} отв. Ø${f1(p.h)}` : ''),
  },
  {
    id: 'ring', name: 'Кольцо', category: 'round', info: 'D, d', file: 'Кольцо', fileKeys: ['D', 'd'],
    params: [prm('D', 'Наружный D, мм', 200, 30, 1500, 10), prm('d', 'Внутренний d, мм', 150, 10, 1400, 5), S_FLAT],
    build: (p) => ({ outer: circle(0, 0, p.D / 2), holes: [circle(0, 0, p.d / 2)], bends: [] }),
    dims: (p) => [lin('D', [-p.D / 2, 0], [p.D / 2, 0], 'bottom'), lin('d', [-p.d / 2, 0], [p.d / 2, 0], 'in')],
    size: (p) => `Ø${f1(p.D)} / Ø${f1(p.d)}`,
  },
  {
    id: 'cap', name: 'Заглушка', category: 'round', info: 'D', file: 'Заглушка', fileKeys: ['D'],
    params: [prm('D', 'Наружный D, мм', 200, 20, 1500, 10), S_FLAT],
    build: (p) => ({ outer: circle(0, 0, p.D / 2), holes: [], bends: [] }),
    dims: (p) => [lin('D', [-p.D / 2, 0], [p.D / 2, 0], 'bottom')],
    size: (p) => `Ø${f1(p.D)}`,
  },
  {
    id: 'cap-holes', name: 'Заглушка с отверстиями', category: 'round', info: 'D, отверстия', file: 'Заглушка_отв', fileKeys: ['D'],
    params: [
      prm('D', 'Наружный D, мм', 200, 30, 1500, 10), prm('P', 'Диаметр центров P, мм', 160, 20, 1450, 5),
      cnt('n', 'Отверстий n, шт.', 8, 1, 48), prm('h', 'Ø отверстий h, мм', 18, 2, 100, 1), S_FLAT,
    ],
    build: (p) => ({ outer: circle(0, 0, p.D / 2), holes: ringHoles(p.n, p.P / 2, p.h), bends: [] }),
    dims: (p) => {
      const t = Math.PI / p.n, c = circle(p.P / 2 * Math.cos(t), p.P / 2 * Math.sin(t), p.h / 2);
      return [
        lin('D', [-p.D / 2, 0], [p.D / 2, 0], 'bottom'), lin('P', [-p.P / 2, 0], [p.P / 2, 0], 'top'),
        lead('n×h', onCircle(c, unit(t)), unit(t), ['n', 'h']),
      ];
    },
    size: (p) => `Ø${f1(p.D)}, ${p.n} отв. Ø${f1(p.h)}`,
  },
  {
    id: 'sector', name: 'Сектор кольца', category: 'round', info: 'R, r, угол', file: 'Сектор', fileKeys: ['R', 'r'],
    params: [
      prm('R', 'Наружный радиус R, мм', 200, 20, 1500, 10), prm('r', 'Внутренний радиус r, мм', 120, 5, 1450, 5),
      prm('al', 'Угол α, °', 90, 5, 355, 5, { shortLabel: 'α' }),
      prm('rc', 'Радиус скругления углов rc, мм', 0, 0, 200, 1),
      cnt('n', 'Отверстий n, шт.', 0, 0, 30), prm('h', 'Ø отверстий h, мм', 14, 2, 200, 1),
      prm('Rh', 'Радиус центров отверстий Rh, мм', 160, 5, 1500, 1), S_FLAT,
    ],
    hidden: (p) => (p.n > 0 ? [] : ['h', 'Rh']),
    checks: (p) => {
      const g = sectorFillet(p);
      return g && g.bad ? [{ level: 'error', msg: `Скругление rc ${f1(p.rc)} мм не помещается в сектор: уменьшите rc` }] : [];
    },
    build: (p) => {
      const a = rad(p.al), holes = [];
      for (let i = 0; i < p.n; i++) {
        const t = a * (i + 0.5) / p.n;
        holes.push(circle(p.Rh * Math.cos(t), p.Rh * Math.sin(t), p.h / 2));
      }
      const g = sectorFillet(p);
      if (!g || g.bad) {
        const c = Math.cos(a), s = Math.sin(a), b = Math.tan(a / 4);
        return { outer: poly([[p.r, 0], [p.R, 0, b], [p.R * c, p.R * s], [p.r * c, p.r * s, -b]]), holes, bends: [] };
      }
      const { xo, xi, fo, fi } = g, P = (r, t) => [r * Math.cos(t), r * Math.sin(t)];
      const bo = Math.tan((fo + Math.PI / 2) / 4), bi = Math.tan((Math.PI / 2 - fi) / 4);
      return {
        outer: poly([
          [xi, 0], [xo, 0, bo], [...P(p.R, fo), Math.tan((a - 2 * fo) / 4)], [...P(p.R, a - fo), bo],
          [...P(xo, a)], [...P(xi, a), bi], [...P(p.r, a - fi), -Math.tan((a - 2 * fi) / 4)], [...P(p.r, fi), bi],
        ]),
        holes, bends: [],
      };
    },
    dims: (p) => {
      const m = rad(p.al) / 2, u = unit(m), v = unit(rad(p.al) * 0.3);
      const out = [
        lead('R', [p.R * v[0], p.R * v[1]], v), lead('r', [p.r * u[0], p.r * u[1]], [-u[0], -u[1]]),
        ang('α', [0, 0], 0, rad(p.al), ['al']),
      ];
      const g = sectorFillet(p);
      if (g && !g.bad && p.rc > 0) {
        const w = unit((g.fo - Math.PI / 2) / 2);
        out.push(lead('rc', [g.xo + p.rc * w[0], p.rc + p.rc * w[1]], w));
      }
      if (p.n > 0) {
        const t = rad(p.al) * 0.5 / p.n, w = unit(t);
        out.push(lead('n×h', [p.Rh * w[0] + p.h / 2 * w[0], p.Rh * w[1] + p.h / 2 * w[1]], w, ['n', 'h']));
        out.push(lin('Rh', [0, 0], [p.Rh * w[0], p.Rh * w[1]], 'in'));
      }
      return out;
    },
    size: (p) => `R${f1(p.R)} / r${f1(p.r)}, ${f1(p.al)}°${p.rc > 0 ? `, rc${f1(p.rc)}` : ''}${p.n > 0 ? `, ${p.n} отв. Ø${f1(p.h)}` : ''}`,
  },
  {
    id: 'sector-circle', name: 'Сектор круга', category: 'round', info: 'R, угол', file: 'Сектор_круга', fileKeys: ['R'],
    params: [
      prm('R', 'Радиус R, мм', 200, 20, 3000, 10), prm('al', 'Угол α, °', 90, 5, 355, 5, { shortLabel: 'α' }), S_FLAT,
    ],
    build: (p) => {
      const a = rad(p.al), b = Math.tan(a / 4);
      return {
        outer: poly([[0, 0], [p.R, 0, b], [p.R * Math.cos(a), p.R * Math.sin(a)]]),
        holes: [], bends: [],
      };
    },
    dims: (p) => {
      const v = unit(rad(p.al) * 0.3);
      return [lead('R', [p.R * v[0], p.R * v[1]], v), ang('α', [0, 0], 0, rad(p.al), ['al'])];
    },
    size: (p) => `R${f1(p.R)}, ${f1(p.al)}°`,
  },

  {
    id: 'rail', name: 'Рельс крановый', category: 'rail', info: 'КР70…КР140, ГОСТ Р 53866', file: 'Рельс', fileKeys: ['type'],
    params: [
      prm('type', 'Тип рельса', 'КР80', 0, 0, 0, { type: 'enum', options: RAIL_TYPES.map((v) => ({ v, t: v })) }),
      S_FLAT,
    ],
    build: (p) => {
      const g = RAILS[p.type], xe = g.b2 / 2;
      return { outer: poly(railOutline(p.type).map(([x, y, b]) => [x + xe, y, b])), holes: [], bends: [] };
    },
    dims: (p) => {
      const g = RAILS[p.type], xe = g.b2 / 2;
      return [
        lin('h', [g.b2, 0], [g.b2, g.h], 'right', []),
        lin('b2', [0, 0], [g.b2, 0], 'bottom', []),
        lin('b', [xe - g.b / 2, g.h], [xe + g.b / 2, g.h], 'top', []),
      ];
    },
    size: (p) => {
      const g = RAILS[p.type];
      return `${p.type}: h${f1(g.h)}, b${f1(g.b)}, b2${f1(g.b2)}, ${f1(g.mass)} кг/м`;
    },
  },

  profilePart('ibeam', { id: 'ibeam', name: 'Двутавр (сечение)', info: 'ГОСТ 8239, №10…60', file: 'Двутавр', label: 'Номер двутавра', prefix: 'И', def: '20' }),
  profilePart('channel', { id: 'channel-section', name: 'Швеллер прокатный (сечение)', info: 'ГОСТ 8240, №5…40', file: 'Швеллер_прокатный', label: 'Номер швеллера', prefix: 'У', def: '20' }),
  profilePart('angle', { id: 'angle-section', name: 'Уголок равнополочный (сечение)', info: 'ГОСТ 8509, 20×3…250×30', file: 'Уголок_сечение', label: 'Размер уголка, мм', prefix: '∟', def: '63×5' }),

  // ===== Плиты =====
  {
    id: 'plate', name: 'Опорная плита', category: 'plate', info: 'A×B, 4 отверстия', file: 'Плита', fileKeys: ['A', 'B'],
    params: [
      prm('A', 'Длина A, мм', 300, 40, 6000, 10), prm('B', 'Ширина B, мм', 300, 40, 6000, 10),
      prm('h', 'Ø отверстий h, мм', 26, 2, 100, 1), prm('a', 'Отступ a, мм', 50, 5, 500, 5), prm('b', 'Отступ b, мм', 50, 5, 500, 5),
      prm('r', 'Радиус углов r, мм', 0, 0, 100, 1), S_FLAT,
    ],
    build: (p) => ({ outer: roundRect(0, 0, p.A, p.B, p.r), holes: corners(p.A, p.B, p.a, p.b, p.h), bends: [] }),
    dims: (p) => {
      const out = [...plateDims(p), lead('4×h', [p.a + p.h / 2 * SQ2, p.b + p.h / 2 * SQ2], [SQ2, SQ2], ['h'])];
      if (p.r > 0) {
        const r = Math.min(p.r, p.A / 2, p.B / 2), q = r * (1 - SQ2);
        out.push(lead('r', [p.A - q, q], [SQ2, -SQ2]));
      }
      return out;
    },
    size: (p) => `${f1(p.A)}×${f1(p.B)}, 4 отв. Ø${f1(p.h)}`,
  },
  {
    id: 'plate-pipe', name: 'Плита под трубу', category: 'plate', info: 'A×B, d трубы, 4 отв.', file: 'Плита_труба', fileKeys: ['A', 'B', 'd'],
    params: [
      prm('A', 'Длина A, мм', 300, 40, 6000, 10), prm('B', 'Ширина B, мм', 300, 40, 6000, 10),
      prm('h', 'Ø отверстий h, мм', 26, 2, 100, 1), prm('a', 'Отступ a, мм', 50, 5, 500, 5), prm('b', 'Отступ b, мм', 50, 5, 500, 5),
      prm('r', 'Радиус углов r, мм', 0, 0, 100, 1), prm('d', 'Ø центрального отв. d, мм', 114, 10, 1500, 2), S_FLAT,
    ],
    build: (p) => ({
      outer: roundRect(0, 0, p.A, p.B, p.r),
      holes: [...corners(p.A, p.B, p.a, p.b, p.h), circle(p.A / 2, p.B / 2, p.d / 2)], bends: [],
    }),
    dims: (p) => {
      const out = [...plateDims(p), lead('4×h', [p.a + p.h / 2 * SQ2, p.b + p.h / 2 * SQ2], [SQ2, SQ2], ['h']),
        lin('d', [p.A / 2 - p.d / 2, p.B / 2], [p.A / 2 + p.d / 2, p.B / 2], 'in')];
      if (p.r > 0) {
        const r = Math.min(p.r, p.A / 2, p.B / 2), q = r * (1 - SQ2);
        out.push(lead('r', [p.A - q, q], [SQ2, -SQ2]));
      }
      return out;
    },
    size: (p) => `${f1(p.A)}×${f1(p.B)}, Ø${f1(p.d)}, 4 отв. Ø${f1(p.h)}`,
  },
  {
    id: 'plate-slots', name: 'Плита с овальными отверстиями', category: 'plate', info: 'A×B, овальные отв.', file: 'Плита_овалы', fileKeys: ['A', 'B'],
    params: [
      prm('A', 'Длина A, мм', 300, 40, 6000, 10), prm('B', 'Ширина B, мм', 300, 40, 6000, 10),
      prm('b1', 'Ширина паза b1, мм', 18, 2, 100, 1), prm('l1', 'Длина паза l1, мм', 40, 4, 300, 1),
      prm('a', 'Отступ a, мм', 50, 5, 500, 5), prm('b', 'Отступ b, мм', 50, 5, 500, 5),
      prm('dir', 'Направление пазов', 'x', 0, 0, 0, { type: 'enum', options: [{ v: 'x', t: 'Вдоль X' }, { v: 'y', t: 'Вдоль Y' }] }),
      S_FLAT,
    ],
    build: (p) => ({
      outer: rect(0, 0, p.A, p.B),
      holes: [[p.a, p.b], [p.A - p.a, p.b], [p.A - p.a, p.B - p.b], [p.a, p.B - p.b]].map(([x, y]) => slot(x, y, p.l1, p.b1, p.dir)),
      bends: [],
    }),
    dims: (p) => {
      const t = Math.max(p.l1, p.b1) / 2;
      const q = p.dir === 'y' ? [p.a + p.b1 / 2, p.b + t] : [p.a + t, p.b + p.b1 / 2];
      return [...plateDims(p), lead('4×b1×l1', q, [SQ2, SQ2], ['b1', 'l1'])];
    },
    size: (p) => `${f1(p.A)}×${f1(p.B)}, 4 паза ${f1(p.b1)}×${f1(p.l1)}`,
  },
  {
    id: 'grid', name: 'Сетка отверстий', category: 'plate', info: 'Ряды × шаг, Ø', file: 'Сетка', fileKeys: ['A', 'B'],
    params: [
      prm('A', 'Длина A, мм', 300, 40, 6000, 10), prm('B', 'Ширина B, мм', 200, 40, 6000, 10),
      prm('h', 'Ø отверстий h, мм', 12, 2, 100, 1), cnt('nx', 'Отверстий по A nx, шт.', 5, 1, 30), cnt('ny', 'Отверстий по B ny, шт.', 3, 1, 30),
      prm('px', 'Шаг по A px, мм', 50, 5, 500, 5), prm('py', 'Шаг по B py, мм', 50, 5, 500, 5), S_FLAT,
    ],
    hidden: (p) => [...(p.nx > 1 ? [] : ['px']), ...(p.ny > 1 ? [] : ['py'])],
    build: (p) => {
      const holes = [];
      for (let i = 0; i < p.nx; i++) for (let j = 0; j < p.ny; j++) {
        holes.push(circle(p.A / 2 + (i - (p.nx - 1) / 2) * p.px, p.B / 2 + (j - (p.ny - 1) / 2) * p.py, p.h / 2));
      }
      return { outer: rect(0, 0, p.A, p.B), holes, bends: [] };
    },
    dims: (p) => {
      const x0 = p.A / 2 - (p.nx - 1) / 2 * p.px, y0 = p.B / 2 - (p.ny - 1) / 2 * p.py;
      const yT = y0 + (p.ny - 1) * p.py;
      const out = [lin('A', [0, 0], [p.A, 0], 'bottom'), lin('B', [p.A, 0], [p.A, p.B], 'right')];
      if (p.nx > 1) out.push(lin('px', [x0, yT], [x0 + p.px, yT], 'top'));
      if (p.ny > 1) out.push(lin('py', [x0, y0], [x0, y0 + p.py], 'left'));
      out.push(lead('nx×ny×h', [x0 + p.h / 2 * SQ2, y0 + p.h / 2 * SQ2], [-SQ2, -SQ2], ['nx', 'ny', 'h']));
      return out;
    },
    size: (p) => `${f1(p.A)}×${f1(p.B)}, ${p.nx}×${p.ny} отв. Ø${f1(p.h)}`,
  },
  {
    id: 'strip-slots', name: 'Пластина с пазами', category: 'plate', info: 'A×B, пазы', file: 'Пластина_пазы', fileKeys: ['A', 'B'],
    params: [
      prm('A', 'Длина A, мм', 300, 40, 6000, 10), prm('B', 'Ширина B, мм', 120, 20, 6000, 10),
      cnt('n', 'Пазов n, шт.', 2, 1, 20), prm('b1', 'Ширина паза b1, мм', 16, 2, 100, 1),
      prm('l1', 'Длина паза l1, мм', 60, 4, 300, 1), prm('p', 'Шаг между центрами p, мм', 120, 10, 6000, 5), S_FLAT,
    ],
    hidden: (p) => (p.n > 1 ? [] : ['p']),
    build: (p) => ({
      outer: rect(0, 0, p.A, p.B),
      holes: Array.from({ length: p.n }, (_, i) => slot(p.A / 2 + (i - (p.n - 1) / 2) * p.p, p.B / 2, p.l1, p.b1, 'x')),
      bends: [],
    }),
    dims: (p) => {
      const x0 = p.A / 2 - (p.n - 1) / 2 * p.p;
      const out = [lin('A', [0, 0], [p.A, 0], 'bottom'), lin('B', [p.A, 0], [p.A, p.B], 'right')];
      if (p.n > 1) out.push(lin('p', [x0, p.B / 2], [x0 + p.p, p.B / 2], 'top'));
      out.push(lead('n×b1×l1', [x0 - p.l1 / 2 + p.b1 / 2 * (1 - SQ2), p.B / 2 + p.b1 / 2 * SQ2], [-SQ2, SQ2], ['n', 'b1', 'l1']));
      return out;
    },
    size: (p) => `${f1(p.A)}×${f1(p.B)}, ${p.n} паза ${f1(p.b1)}×${f1(p.l1)}`,
  },
  {
    id: 'flange-sq', name: 'Фланец квадратный', category: 'plate', info: 'A, d, 4 отверстия', file: 'Фланец_кв', fileKeys: ['A', 'd'],
    params: [
      prm('A', 'Сторона A, мм', 200, 40, 1500, 10), prm('d', 'Внутренний d, мм', 110, 10, 1400, 5),
      prm('P', 'Шаг отверстий P, мм', 150, 10, 1450, 5), prm('h', 'Ø отверстий h, мм', 18, 2, 100, 1),
      prm('r', 'Радиус углов r, мм', 15, 0, 100, 1), S_FLAT,
    ],
    build: (p) => ({
      outer: roundRect(0, 0, p.A, p.A, p.r),
      holes: [circle(p.A / 2, p.A / 2, p.d / 2), ...corners(p.A, p.A, (p.A - p.P) / 2, (p.A - p.P) / 2, p.h)], bends: [],
    }),
    dims: (p) => {
      const o = (p.A - p.P) / 2, out = [
        lin('A', [0, 0], [p.A, 0], 'bottom'), lin('P', [o, p.A - o], [p.A - o, p.A - o], 'top'),
        lin('d', [p.A / 2 - p.d / 2, p.A / 2], [p.A / 2 + p.d / 2, p.A / 2], 'in'),
        lead('4×h', [o + p.h / 2 * SQ2, o + p.h / 2 * SQ2], [-SQ2, -SQ2], ['h']),
      ];
      if (p.r > 0) {
        const r = Math.min(p.r, p.A / 2), q = r * (1 - SQ2);
        out.push(lead('r', [p.A - q, q], [SQ2, -SQ2]));
      }
      return out;
    },
    size: (p) => `${f1(p.A)}×${f1(p.A)}, Ø${f1(p.d)}, 4 отв. Ø${f1(p.h)}`,
  },
  {
    id: 'strip-holes', name: 'Полоса с отверстиями', category: 'plate', info: 'Длина, шаг, Ø', file: 'Полоса', fileKeys: ['L', 'B'],
    params: [
      prm('L', 'Длина L, мм', 400, 30, 3000, 10), prm('B', 'Ширина B, мм', 50, 10, 1000, 5),
      prm('h', 'Ø отверстий h, мм', 14, 2, 100, 1), cnt('n', 'Отверстий n, шт.', 4, 1, 40),
      prm('p', 'Шаг p, мм', 100, 5, 500, 5), S_FLAT,
    ],
    hidden: (p) => (p.n > 1 ? [] : ['p']),
    build: (p) => ({
      outer: rect(0, 0, p.L, p.B),
      holes: Array.from({ length: p.n }, (_, i) => circle(p.L / 2 + (i - (p.n - 1) / 2) * p.p, p.B / 2, p.h / 2)), bends: [],
    }),
    dims: (p) => {
      const x0 = p.L / 2 - (p.n - 1) / 2 * p.p;
      const out = [lin('L', [0, 0], [p.L, 0], 'bottom'), lin('B', [p.L, 0], [p.L, p.B], 'right')];
      if (p.n > 1) out.push(lin('p', [x0, p.B / 2], [x0 + p.p, p.B / 2], 'top'));
      out.push(lead('n×h', [x0 - p.h / 2 * SQ2, p.B / 2 + p.h / 2 * SQ2], [-SQ2, SQ2], ['n', 'h']));
      return out;
    },
    size: (p) => `${f1(p.L)}×${f1(p.B)}, ${p.n} отв. Ø${f1(p.h)}`,
  },

  // ===== Косынки =====
  {
    id: 'gusset', name: 'Косынка', category: 'gusset', info: 'Катеты, притупление', file: 'Косынка', fileKeys: ['A', 'B'],
    params: [
      prm('A', 'Катет A, мм', 150, 20, 1500, 5), prm('B', 'Катет B, мм', 150, 20, 1500, 5),
      prm('c', 'Притупление c, мм', 20, 0, 200, 1), prm('f', 'Срез угла f, мм', 20, 0, 200, 1), S_FLAT,
    ],
    build: (p) => ({
      outer: poly([[p.f, 0], [p.A, 0], [p.A, p.c], [p.c, p.B], [0, p.B], [0, p.f]]), holes: [], bends: [],
    }),
    dims: (p) => {
      const out = [lin('A', [0, 0], [p.A, 0], 'bottom'), lin('B', [0, 0], [0, p.B], 'left')];
      if (p.c > 0) out.push(lin('c', [p.A, 0], [p.A, p.c], 'right'));
      if (p.f > 0) out.push(lin('f', [0, 0], [p.f, 0], 'bottom'));
      return out;
    },
    size: (p) => `${f1(p.A)}×${f1(p.B)}`,
  },
  {
    id: 'gusset-holes', name: 'Косынка с отверстиями', category: 'gusset', info: 'Катеты, шаг, Ø', file: 'Косынка_отв', fileKeys: ['A', 'B'],
    params: [
      prm('A', 'Катет A, мм', 200, 40, 1500, 5), prm('B', 'Катет B, мм', 200, 40, 1500, 5),
      prm('c', 'Притупление c, мм', 20, 0, 200, 1), prm('f', 'Срез угла f, мм', 20, 0, 200, 1),
      prm('h', 'Ø отверстий h, мм', 14, 2, 100, 1), prm('e', 'Отступ e, мм', 40, 5, 300, 5),
      prm('p', 'Шаг p, мм', 60, 5, 500, 5), cnt('n', 'Отверстий вдоль катета n, шт.', 2, 1, 10), S_FLAT,
    ],
    hidden: (p) => (p.n > 1 ? [] : ['p']),
    build: (p) => {
      const holes = [];
      for (let i = 0; i < p.n; i++) holes.push(circle(p.e + i * p.p, p.e, p.h / 2));
      for (let i = 1; i < p.n; i++) holes.push(circle(p.e, p.e + i * p.p, p.h / 2));
      return { outer: poly([[p.f, 0], [p.A, 0], [p.A, p.c], [p.c, p.B], [0, p.B], [0, p.f]]), holes, bends: [] };
    },
    dims: (p) => {
      const out = [lin('A', [0, 0], [p.A, 0], 'bottom'), lin('B', [0, 0], [0, p.B], 'left'),
        lin('e', [0, 0], [p.e, p.e], 'bottom'),
        lead('n×h', [p.e + p.h / 2 * SQ2, p.e + p.h / 2 * SQ2], [SQ2, SQ2], ['n', 'h'])];
      if (p.c > 0) out.push(lin('c', [p.A, 0], [p.A, p.c], 'right'));
      if (p.f > 0) out.push(lin('f', [0, 0], [p.f, 0], 'bottom'));
      if (p.n > 1) out.push(lin('p', [p.e, p.e], [p.e, p.e + p.p], 'left'));
      return out;
    },
    size: (p) => `${f1(p.A)}×${f1(p.B)}, ${2 * p.n - 1} отв. Ø${f1(p.h)}`,
  },
  {
    id: 'rib', name: 'Ребро жёсткости', category: 'gusset', info: 'Трапеция, 2 скоса', file: 'Ребро', fileKeys: ['A', 'B'],
    params: [
      prm('A', 'Ширина A, мм', 200, 30, 1500, 10), prm('B', 'Высота B, мм', 120, 20, 1500, 5),
      prm('cx', 'Срез по ширине cx, мм', 40, 0, 400, 1), prm('cy', 'Срез по высоте cy, мм', 40, 0, 400, 1), S_FLAT,
    ],
    build: (p) => ({
      outer: poly([[p.cx, 0], [p.A - p.cx, 0], [p.A, p.cy], [p.A, p.B], [0, p.B], [0, p.cy]]), holes: [], bends: [],
    }),
    dims: (p) => {
      const out = [lin('A', [0, p.B], [p.A, p.B], 'top'), lin('B', [0, 0], [0, p.B], 'left')];
      if (p.cx > 0) out.push(lin('cx', [0, 0], [p.cx, 0], 'bottom'));
      if (p.cy > 0) out.push(lin('cy', [p.A, 0], [p.A, p.cy], 'right'));
      return out;
    },
    size: (p) => `${f1(p.A)}×${f1(p.B)}, скосы ${f1(p.cx)}×${f1(p.cy)}`,
  },
  {
    id: 'rib-i', name: 'Ребро для двутавра', category: 'gusset', info: 'Высота, вырезы', file: 'Ребро_двутавр', fileKeys: ['H', 'B'],
    params: [
      prm('H', 'Высота H, мм', 180, 30, 1500, 5), prm('B', 'Ширина B, мм', 80, 20, 1000, 5),
      prm('cx', 'Вырез по ширине cx, мм', 20, 0, 300, 1), prm('cy', 'Вырез по высоте cy, мм', 20, 0, 300, 1), S_FLAT,
    ],
    build: (p) => ({
      outer: poly([[p.cx, 0], [p.B, 0], [p.B, p.H], [p.cx, p.H], [0, p.H - p.cy], [0, p.cy]]), holes: [], bends: [],
    }),
    dims: (p) => {
      const out = [lin('H', [p.B, 0], [p.B, p.H], 'right'), lin('B', [0, 0], [p.B, 0], 'bottom')];
      if (p.cx > 0) out.push(lin('cx', [0, p.H], [p.cx, p.H], 'top'));
      if (p.cy > 0) out.push(lin('cy', [0, 0], [0, p.cy], 'left'));
      return out;
    },
    size: (p) => `${f1(p.H)}×${f1(p.B)}`,
  },
  {
    id: 'lug', name: 'Проушина', category: 'gusset', info: 'R, отверстие, высота', file: 'Проушина', fileKeys: ['R', 'd'],
    params: [
      prm('R', 'Радиус R, мм', 40, 10, 500, 1), prm('H', 'Высота центра H, мм', 60, 5, 1000, 5),
      prm('d', 'Ø отверстия d, мм', 32, 4, 900, 1), S_FLAT,
    ],
    build: (p) => ({
      outer: poly([[-p.R, 0], [p.R, 0], [p.R, p.H, 1], [-p.R, p.H]]),
      holes: [circle(0, p.H, p.d / 2)], bends: [],
    }),
    dims: (p) => [
      lead('R', [p.R * SQ2, p.H + p.R * SQ2], [SQ2, SQ2]),
      lin('H', [p.R, 0], [p.R, p.H], 'right'),
      lin('d', [-p.d / 2, p.H], [p.d / 2, p.H], 'in'),
    ],
    size: (p) => `R${f1(p.R)}, отв. Ø${f1(p.d)}`,
  },
  {
    id: 'shackle', name: 'Серьга', category: 'gusset', info: 'Межцентровое, R, d', file: 'Серьга', fileKeys: ['C', 'R'],
    params: [
      prm('C', 'Межцентровое C, мм', 100, 10, 1000, 5), prm('R', 'Радиус R, мм', 30, 8, 300, 1),
      prm('d', 'Ø отверстий d, мм', 25, 2, 500, 1), S_FLAT,
    ],
    build: (p) => ({
      outer: slot(p.C / 2, 0, p.C + 2 * p.R, 2 * p.R, 'x'),
      holes: [circle(0, 0, p.d / 2), circle(p.C, 0, p.d / 2)], bends: [],
    }),
    dims: (p) => [
      lin('C', [0, 0], [p.C, 0], 'bottom'),
      lead('R', [-p.R * SQ2, p.R * SQ2], [-SQ2, SQ2]),
      lin('d', [p.C - p.d / 2, 0], [p.C + p.d / 2, 0], 'in'),
    ],
    size: (p) => `C${f1(p.C)}, R${f1(p.R)}, 2 отв. Ø${f1(p.d)}`,
  },
  {
    id: 'saddle', name: 'Ложемент', category: 'gusset', info: 'Ø трубы, A×B', file: 'Ложемент', fileKeys: ['A', 'D'],
    params: [
      prm('A', 'Ширина A, мм', 200, 30, 1500, 10), prm('H', 'Высота H, мм', 100, 10, 1500, 5),
      prm('D', 'Ø трубы D, мм', 114, 10, 1400, 1), prm('z', 'Зазор z, мм', 1, 0, 20, 0.5),
      prm('t', 'Толщина под трубой t, мм', 40, 5, 500, 5), S_FLAT,
    ],
    build: (p) => {
      const r = p.D / 2 + p.z, yc = p.t + r, cx = p.A / 2;
      const dy = Math.max(0, yc - p.H);
      const w = Math.sqrt(Math.max(0, r * r - dy * dy));
      const beta = Math.asin(Math.min(1, dy / r));
      const bulge = -Math.tan((Math.PI - 2 * beta) / 4);
      const pts = [[0, 0], [p.A, 0], [p.A, p.H], [cx + w, p.H]];
      if (p.H > yc) pts.push([cx + r, yc, bulge], [cx - r, yc], [cx - r, p.H]);
      else pts.push([cx + w, p.H, bulge], [cx - w, p.H]);
      pts.push([0, p.H]);
      return { outer: poly(pts), holes: [], bends: [] };
    },
    dims: (p) => {
      const r = p.D / 2 + p.z, yc = p.t + r, cx = p.A / 2;
      return [
        lin('A', [0, 0], [p.A, 0], 'bottom'), lin('H', [p.A, 0], [p.A, p.H], 'right'),
        lin('t', [cx, 0], [cx, p.t], 'left'),
        lead('D', [cx - r * SQ2, yc - r * SQ2], [SQ2, SQ2]),
        lead('z', [cx + r * Math.cos(rad(-60)), yc + r * Math.sin(rad(-60))], [0, 1]),
      ];
    },
    checks: (p) => {
      const r = p.D / 2 + p.z, yc = p.t + r, out = [];
      if (p.H <= p.t) out.push({ level: 'error', msg: `Высота H ${f1(p.H)} мм не больше толщины под трубой t ${f1(p.t)} мм` });
      else {
        const dy = Math.max(0, yc - p.H), w = Math.sqrt(Math.max(0, r * r - dy * dy));
        const shelf = p.A / 2 - w;
        if (shelf < 1) out.push({ level: 'error', msg: `Верхняя полка ${f1(shelf)} мм уже 1 мм` });
      }
      return out;
    },
    size: (p) => `${f1(p.A)}×${f1(p.H)}, труба Ø${f1(p.D)}`,
  },
  {
    id: 'angle-flat', name: 'Уголок плоский', category: 'gusset', info: 'A×B, ширина', file: 'Уголок_плоский', fileKeys: ['A', 'B'],
    params: [
      prm('A', 'Длина A, мм', 150, 20, 1500, 5), prm('B', 'Высота B, мм', 150, 20, 1500, 5),
      prm('w1', 'Ширина полки w1, мм', 50, 5, 700, 1), prm('w2', 'Ширина полки w2, мм', 50, 5, 700, 1), S_FLAT,
    ],
    build: (p) => ({
      outer: poly([[0, 0], [p.A, 0], [p.A, p.w2], [p.w1, p.w2], [p.w1, p.B], [0, p.B]]), holes: [], bends: [],
    }),
    dims: (p) => [
      lin('A', [0, 0], [p.A, 0], 'bottom'), lin('B', [0, 0], [0, p.B], 'left'),
      lin('w1', [0, p.B], [p.w1, p.B], 'top'), lin('w2', [p.A, 0], [p.A, p.w2], 'right'),
    ],
    checks: (p) => {
      const out = [];
      if (p.w1 >= p.A) out.push({ level: 'error', msg: `Ширина w1 ${f1(p.w1)} мм не меньше длины A ${f1(p.A)} мм` });
      if (p.w2 >= p.B) out.push({ level: 'error', msg: `Ширина w2 ${f1(p.w2)} мм не меньше высоты B ${f1(p.B)} мм` });
      return out;
    },
    size: (p) => `${f1(p.A)}×${f1(p.B)}, полки ${f1(p.w1)}/${f1(p.w2)}`,
  },

  // ===== Гибка =====
  {
    id: 'angle-bent', name: 'Уголок гнутый', category: 'bend', info: 'Полки, длина, R', file: 'Уголок', fileKeys: ['A', 'B', 'L'],
    params: [prm('A', 'Полка A, мм', 50, 5, 1000, 5), prm('B', 'Полка B, мм', 50, 5, 1000, 5), prm('L', 'Длина L, мм', 200, 20, 3000, 10), sThin(3)],
    build: (p, ctx) => {
      const b = bendCtx(p, ctx), u = unfoldAngle(p, b.bd);
      return { ...strip(u.width, p.L, u.lines), meta: { width: u.width, bd: b.bd, lines: u.lines } };
    },
    section: (p, ctx) => {
      const rc = ctx.R + p.S / 2;
      const outer = thicken([[p.S / 2, p.A], [p.S / 2, p.S / 2], [p.B, p.S / 2]], p.S, rc);
      const c = ctx.R + p.S, u = [SQ2, SQ2];
      return {
        shape: { outer, holes: [], bends: [] },
        dims: [
          tag(lin('A', [0, 0], [0, p.A], 'left'), 'section'), tag(lin('B', [0, 0], [p.B, 0], 'bottom'), 'section'),
          tag(lin('S', [0, p.A], [p.S, p.A], 'top'), 'section'),
          tag(lead('R', [c - ctx.R * u[0], c - ctx.R * u[1]], u), 'section'),
        ],
      };
    },
    dims: (p, ctx) => {
      const b = bendCtx(p, ctx), W = unfoldAngle(p, b.bd).width;
      return unfoldDims2(W, p.L);
    },
    checks: (p, ctx) => checkSpans(p, ctx, { flanges: [['A', p.A], ['B', p.B]] }),
    size: (p) => `${f1(p.A)}×${f1(p.B)}×${f1(p.L)}`,
  },
  {
    id: 'channel', name: 'Швеллер гнутый', category: 'bend', info: 'Полки, стенка, R', file: 'Швеллер', fileKeys: ['A', 'B', 'C', 'L'],
    params: [
      prm('A', 'Полка A, мм', 50, 5, 1000, 5), prm('B', 'Стенка B, мм', 100, 5, 1500, 5), prm('C', 'Полка C, мм', 50, 5, 1000, 5),
      prm('L', 'Длина L, мм', 200, 20, 12000, 10), sThin(3),
    ],
    build: (p, ctx) => {
      const b = bendCtx(p, ctx), u = unfoldChannel(p, b.bd);
      return { ...strip(u.width, p.L, u.lines), meta: { width: u.width, bd: b.bd, lines: u.lines } };
    },
    section: (p, ctx) => {
      const rc = ctx.R + p.S / 2;
      const outer = thicken([[p.S / 2, p.A], [p.S / 2, p.S / 2], [p.B - p.S / 2, p.S / 2], [p.B - p.S / 2, p.C]], p.S, rc);
      const c = ctx.R + p.S, u = [SQ2, SQ2];
      return {
        shape: { outer, holes: [], bends: [] },
        dims: [
          tag(lin('A', [0, 0], [0, p.A], 'left'), 'section'), tag(lin('B', [0, 0], [p.B, 0], 'bottom'), 'section'),
          tag(lin('C', [p.B, 0], [p.B, p.C], 'right'), 'section'), tag(lin('S', [0, p.A], [p.S, p.A], 'top'), 'section'),
          tag(lead('R', [c - ctx.R * u[0], c - ctx.R * u[1]], u), 'section'),
        ],
      };
    },
    dims: (p, ctx) => unfoldDims2(unfoldChannel(p, bendCtx(p, ctx).bd).width, p.L),
    checks: (p, ctx) => checkSpans(p, ctx, { flanges: [['A', p.A], ['C', p.C]], spans: [['B', p.B]] }),
    size: (p) => `${f1(p.A)}×${f1(p.B)}×${f1(p.C)}×${f1(p.L)}`,
  },
  {
    id: 'box', name: 'Короб', category: 'bend', info: 'Развёртка, 4 гиба', file: 'Короб', fileKeys: ['L', 'W', 'H'],
    params: [
      prm('L', 'Длина L, мм', 200, 30, 2000, 10), prm('W', 'Ширина W, мм', 150, 30, 2000, 10),
      prm('H', 'Высота H, мм', 50, 10, 500, 5), prm('g', 'Зазор в углах g, мм', 0.5, 0, 10, 0.5), sThin(2),
    ],
    build: (p, ctx) => {
      const b = bendCtx(p, ctx), u = unfoldBox(p, p.S, b.bd), { X, Y, a, t } = u;
      const outer = poly([
        [a + t, 0], [X - a - t, 0], [X - a - t, a], [X - a, a], [X - a, a + t], [X, a + t],
        [X, Y - a - t], [X - a, Y - a - t], [X - a, Y - a], [X - a - t, Y - a], [X - a - t, Y],
        [a + t, Y], [a + t, Y - a], [a, Y - a], [a, Y - a - t], [0, Y - a - t],
        [0, a + t], [a, a + t], [a, a], [a + t, a],
      ]);
      const bends = [
        { x1: a + t, y1: a, x2: X - a - t, y2: a, dir: 'up' }, { x1: a + t, y1: Y - a, x2: X - a - t, y2: Y - a, dir: 'up' },
        { x1: a, y1: a + t, x2: a, y2: Y - a - t, dir: 'up' }, { x1: X - a, y1: a + t, x2: X - a, y2: Y - a - t, dir: 'up' },
      ];
      return { outer, holes: [], bends, meta: { X, Y, a, t, bd: b.bd, flapX: u.flapX, flapY: u.flapY, boxLines: true } };
    },
    dims: (p, ctx) => {
      const b = bendCtx(p, ctx), { X, Y, a, t } = unfoldBox(p, p.S, b.bd);
      const out = [
        tag(lin('L', [a, 0], [X - a, 0], 'bottom'), 'unfold'),
        tag(lin('W', [X, a], [X, Y - a], 'right'), 'unfold'),
        tag(lin('H', [a + t, 0], [a + t, a], 'left'), 'unfold'),
      ];
      if (p.g > 0) out.push(tag(lead('g', [a + t, a + t * 0.5], [-SQ2, -SQ2]), 'unfold'));
      return out;
    },
    checks: (p, ctx) => checkSpans(p, ctx, { flanges: [['H', p.H]], spans: [['L', p.L], ['W', p.W]] }),
    size: (p) => `${f1(p.L)}×${f1(p.W)}×${f1(p.H)}`,
  },
  {
    id: 'z', name: 'Z-профиль', category: 'bend', info: 'Полки, стенка, R', file: 'Z-профиль', fileKeys: ['A', 'B', 'C', 'L'],
    params: [
      prm('A', 'Полка A, мм', 40, 5, 1000, 5), prm('B', 'Стенка B, мм', 80, 5, 1000, 5), prm('C', 'Полка C, мм', 40, 5, 1000, 5),
      prm('L', 'Длина L, мм', 200, 20, 3000, 10), sThin(3),
    ],
    build: (p, ctx) => {
      const b = bendCtx(p, ctx), u = unfoldZ(p, b.bd);
      return { ...strip(u.width, p.L, u.lines), meta: { width: u.width, bd: b.bd, lines: u.lines } };
    },
    section: (p, ctx) => {
      const rc = ctx.R + p.S / 2, S = p.S;
      const outer = thicken([[S - p.A, S / 2], [S / 2, S / 2], [S / 2, p.B - S / 2], [p.C, p.B - S / 2]], S, rc);
      const R = ctx.R, c = [-R, R + S], u = [-SQ2, SQ2];
      return {
        shape: { outer, holes: [], bends: [] },
        dims: [
          tag(lin('A', [S - p.A, 0], [S, 0], 'bottom'), 'section'), tag(lin('C', [0, p.B], [p.C, p.B], 'top'), 'section'),
          tag(lin('B', [S - p.A, 0], [0, p.B], 'left'), 'section'), tag(lin('S', [p.C, p.B - S], [p.C, p.B], 'right'), 'section'),
          tag(lead('R', [c[0] + R * SQ2, c[1] - R * SQ2], u), 'section'),
        ],
      };
    },
    dims: (p, ctx) => unfoldDims2(unfoldZ(p, bendCtx(p, ctx).bd).width, p.L),
    checks: (p, ctx) => checkSpans(p, ctx, { flanges: [['A', p.A], ['C', p.C]], spans: [['B', p.B]], hat: ['B', p.B] }),
    size: (p) => `${f1(p.A)}×${f1(p.B)}×${f1(p.C)}×${f1(p.L)}`,
  },
  {
    id: 'hat', name: 'Корытный профиль', category: 'bend', info: 'Полки, высота, верх, R', file: 'Корытный', fileKeys: ['A', 'H', 'B', 'L'],
    params: [
      prm('A', 'Полка A, мм', 30, 5, 500, 5), prm('H', 'Высота H, мм', 50, 5, 500, 5), prm('B', 'Верх B, мм', 80, 5, 1000, 5),
      prm('L', 'Длина L, мм', 200, 20, 3000, 10), sThin(3),
    ],
    build: (p, ctx) => {
      const b = bendCtx(p, ctx), u = unfoldHat(p, b.bd);
      return { ...strip(u.width, p.L, u.lines), meta: { width: u.width, bd: b.bd, lines: u.lines } };
    },
    section: (p, ctx) => {
      const S = p.S, rc = ctx.R + S / 2, R = ctx.R, hb = p.B / 2;
      const xe = hb - S + p.A;
      const outer = thicken([
        [-xe, S / 2], [-hb + S / 2, S / 2], [-hb + S / 2, p.H - S / 2], [hb - S / 2, p.H - S / 2], [hb - S / 2, S / 2], [xe, S / 2],
      ], S, rc);
      const c = [-hb - R, S + R];
      return {
        shape: { outer, holes: [], bends: [] },
        dims: [
          tag(lin('A', [-xe, 0], [-hb + S, 0], 'bottom'), 'section'), tag(lin('H', [-xe, 0], [-hb, p.H], 'left'), 'section'),
          tag(lin('B', [-hb, p.H], [hb, p.H], 'top'), 'section'), tag(lin('S', [xe, 0], [xe, S], 'right'), 'section'),
          tag(lin('B+2(A−S)', [-xe, 0], [xe, 0], 'bottom', []), 'section'),
          tag(lead('R', [c[0] + R * SQ2, c[1] - R * SQ2], [-SQ2, SQ2]), 'section'),
        ],
      };
    },
    dims: (p, ctx) => unfoldDims2(unfoldHat(p, bendCtx(p, ctx).bd).width, p.L),
    checks: (p, ctx) => checkSpans(p, ctx, {
      flanges: [['A', p.A]], spans: [['H', p.H], ['B', p.B]], hat: ['H', p.H],
    }),
    size: (p) => `${f1(p.A)}×${f1(p.H)}×${f1(p.B)}×${f1(p.L)}`,
  },
];

function unfoldDims2(W, L) {
  return [tag(lin('L', [W, 0], [W, L], 'right', ['L']), 'unfold'), tag(lin('Wр', [0, 0], [W, 0], 'bottom', []), 'unfold')];
}

// порядок в каталоге как в макете
const ORDER = ['flange', 'gusset', 'plate-pipe', 'angle-bent', 'saddle', 'shackle', 'plate-slots', 'channel', 'z', 'hat',
  'gusset-holes', 'grid', 'rib-i', 'cap-holes', 'box', 'plate', 'lug', 'ring', 'rib', 'cap', 'strip-slots', 'flange-sq',
  'sector', 'sector-circle', 'angle-flat', 'strip-holes', 'rail', 'ibeam', 'channel-section', 'angle-section'];

export const GALLERY = ORDER.map((id) => PARTS.find((p) => p.id === id));
export const partById = (id) => PARTS.find((p) => p.id === id) || null;
export const isBend = (part) => part.category === 'bend';

export function defaultParams(part) {
  return Object.fromEntries(part.params.map((q) => [q.id, q.def]));
}

export { f1 };
