// Расчёт детали и проверки (раздел 5 задания).
import {
  contours, shapeStats, massKg, relation, contourBBox, contourSegDist, isCircle, normalizeShape,
} from './geometry.js';
import { findKRow, kValid, rValid, K_START } from './bend.js';
import { f1, isBend } from './parts.js';

export const DEFAULT_COEF = { web: 1, hole: 1, flange: 6, close: 12 };

const fmt = (x) => f1(x);
const letter = (q) => q.shortLabel || q.id;

/** Проверка введённых значений. Пустое, не число, вне пределов — ошибка. */
export function validateParams(part, p) {
  const out = [];
  for (const q of part.params) {
    if (q.type === 'enum') continue;
    const v = p[q.id];
    if (v === null || v === undefined || typeof v !== 'number' || !Number.isFinite(v)) {
      out.push({ level: 'error', field: q.id, msg: `Размер ${letter(q)}: введите число от ${fmt(q.min)} до ${fmt(q.max)}` });
    } else if (v < q.min - 1e-9 || v > q.max + 1e-9) {
      out.push({ level: 'error', field: q.id, msg: `Размер ${letter(q)} = ${fmt(v)} вне допустимых пределов ${fmt(q.min)}…${fmt(q.max)}` });
    } else if (q.int && !Number.isInteger(v)) {
      out.push({ level: 'error', field: q.id, msg: `Размер ${letter(q)} должен быть целым числом` });
    }
  }
  return out;
}

/** Контекст расчёта: плотность, группа, R и K из таблицы (для гнутых). */
export function makeCtx(part, p, material, kTables, coef, fixed) {
  const ctx = { S: p.S, density: material.density, group: material.group, coef: { ...DEFAULT_COEF, ...coef }, R: p.S, K: K_START, missing: false, starter: false, bendRow: null };
  if (!isBend(part)) return ctx;
  if (fixed) { ctx.R = fixed.R; ctx.K = fixed.K; ctx.starter = !!fixed.starter; return ctx; }
  const row = Number.isFinite(p.S) ? findKRow(kTables, material.group, p.S) : null;
  if (!row) { ctx.missing = true; return ctx; }
  ctx.bendRow = row;
  if (!rValid(row.R) || !kValid(row.K)) { ctx.badRow = true; return ctx; }
  ctx.R = row.R; ctx.K = row.K; ctx.starter = !!row.starter;
  return ctx;
}

const bunch = (list, level, text) => list.length && { level, msg: text(list) };

function geometryChecks(shape, S, coef, p) {
  const msgs = [];
  const outer = shape.outer, holes = shape.holes || [];
  const bad = { cross: [], touch: [], out: [], nested: [] };
  const gaps = [];
  holes.forEach((h, i) => {
    const r = relation(h, outer);
    if (r.kind === 'a_in_b') gaps.push({ gap: r.gap, what: 'отверстие и наружный контур' });
    else if (r.kind === 'cross') bad.cross.push(i);
    else if (r.kind === 'touch') bad.touch.push(i);
    else bad.out.push(i);
  });
  for (let i = 0; i < holes.length; i++) {
    for (let j = i + 1; j < holes.length; j++) {
      const r = relation(holes[i], holes[j]);
      if (r.kind === 'apart') gaps.push({ gap: r.gap, what: 'отверстия' });
      else if (r.kind === 'cross') bad.cross.push(i);
      else if (r.kind === 'touch') bad.touch.push(i);
      else bad.nested.push(i);
    }
  }
  const e1 = bunch(bad.cross, 'error', () => 'Контуры пересекаются. Измените размеры');
  const e2 = bunch(bad.touch, 'error', () => 'Контуры касаются друг друга. Измените размеры');
  const e3 = bunch(bad.out, 'error', () => 'Отверстие выходит за наружный контур. Измените размеры');
  const e4 = bunch(bad.nested, 'error', () => 'Одно отверстие лежит внутри другого. Измените размеры');
  [e1, e2, e3, e4].forEach((m) => m && msgs.push(m));
  const hasGeomError = msgs.length > 0;

  if (!hasGeomError && gaps.length) {
    const min = gaps.reduce((a, b) => (b.gap < a.gap ? b : a));
    const lim = coef.web * S;
    if (min.gap < lim - 1e-9) {
      const lead = coef.web === 1 ? `толщины листа ${fmt(S)} мм` : `${fmt(coef.web)}·S = ${fmt(lim)} мм`;
      msgs.push({ level: 'warn', msg: `Перемычка ${fmt(min.gap)} мм меньше ${lead}` });
    }
  }
  if (!hasGeomError) {
    let worst = null;
    for (const h of holes) {
      const b = contourBBox(h), w = Math.min(b.x1 - b.x0, b.y1 - b.y0);
      if (w < coef.hole * S - 1e-9 && (!worst || w < worst.w)) worst = { w, circle: isCircle(h) };
    }
    if (worst) {
      const lim = coef.hole === 1 ? `толщины листа ${fmt(S)} мм` : `${fmt(coef.hole)}·S = ${fmt(coef.hole * S)} мм`;
      msgs.push({ level: 'warn', msg: worst.circle ? `Отверстие Ø${fmt(worst.w)} мм меньше ${lim}` : `Паз шириной ${fmt(worst.w)} мм у́же ${lim}` });
    }
    if ((shape.bends || []).length && holes.length) {
      const R = p.__R || 0, lim = 2 * S + R;
      let near = Infinity;
      for (const h of holes) for (const b of shape.bends) near = Math.min(near, contourSegDist(h, b));
      if (near < lim) msgs.push({ level: 'warn', msg: `Край отверстия в ${fmt(near)} мм от линии гиба, меньше 2S + R = ${fmt(lim)} мм` });
    }
  }
  return msgs;
}

/**
 * Полный расчёт детали.
 * opts: { material, kTables, coef, fixed: {R, K} }
 * Возвращает { shape, stats, mass, messages, hasError, ctx }.
 */
export function evaluate(part, p, opts) {
  const coef = { ...DEFAULT_COEF, ...(opts.coef || {}) };
  const ctx = makeCtx(part, p, opts.material, opts.kTables || {}, coef, opts.fixed);
  const messages = validateParams(part, p);
  if (messages.length) {
    return { shape: null, stats: null, mass: 0, messages, hasError: true, ctx };
  }
  if (isBend(part)) {
    if (ctx.missing) {
      messages.push({ level: 'error', msg: `Для толщины ${fmt(p.S)} мм нет строки в таблице K-фактора (${ctx.group}). Добавьте строку`, link: { href: '#/kfactor', text: 'Добавить строку' } });
    } else if (ctx.badRow) {
      messages.push({ level: 'error', msg: `В таблице K-фактора для ${fmt(p.S)} мм (${ctx.group}) недопустимые значения`, link: { href: '#/kfactor', text: 'Исправить' } });
    }
  }
  const raw = part.build(p, ctx);
  const shape = { outer: raw.outer, holes: raw.holes || [], bends: raw.bends || [], meta: raw.meta };
  const stats = shapeStats(shape);
  const mass = massKg(stats.area, p.S, opts.material.density);
  if (part.checks) messages.push(...part.checks(p, ctx));
  messages.push(...geometryChecks(shape, p.S, coef, { __R: isBend(part) ? ctx.R : 0 }));
  messages.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  return { shape, stats, mass, messages, hasError: messages.some((m) => m.level === 'error'), ctx };
}

/** Данные для экспорта: контур, сдвинутый в (0,0). */
export const exportShape = (res) => normalizeShape(res.shape);

export { contours };
