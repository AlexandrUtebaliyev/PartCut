// Расчёт гибки на 90°. R — внутренний радиус, K — коэффициент нейтрального слоя.
import { GROUPS } from './materials.js';

export const K_START = 0.42;
export const K_MIN_EXCL = 0;
export const K_MAX = 0.5;
export const K_STEP_S = [2, 3, 4, 5, 6, 8];

/** Вычет на гиб 90°. */
export const bendDeduction = (R, S, K) => 2 * (R + S) - Math.PI / 2 * (R + K * S);

export const kValid = (K) => Number.isFinite(K) && K > 0 && K <= K_MAX;
export const rValid = (R) => Number.isFinite(R) && R >= 0;

/** Подбор K по пробному гибу: полки A и B снаружи, Lz — длина заготовки. */
export function kFromTrial({ S, R, A, B, Lz }) {
  const bd = A + B - Lz;
  const K = ((2 * (R + S) - bd) * 2 / Math.PI - R) / S;
  return { bd, K };
}

export function defaultKTables() {
  const t = {};
  for (const g of GROUPS) t[g] = K_STEP_S.map((S) => ({ S, R: S, K: K_START, starter: true }));
  return t;
}

/** Строка таблицы для группы и толщины; интерполяции нет. */
export function findKRow(tables, group, S) {
  return (tables[group] || []).find((r) => Math.abs(r.S - S) < 1e-9) || null;
}

/**
 * Развёртки. Каждая возвращает { width, lines: [{ pos, dir }] }:
 * ширина заготовки поперёк гибов и положения линий гиба от края.
 */
export function unfoldAngle({ A, B }, bd) {
  return { width: A + B - bd, lines: [{ pos: A - bd / 2, dir: 'up' }] };
}

export function unfoldChannel({ A, B, C }, bd) {
  return {
    width: A + B + C - 2 * bd,
    lines: [{ pos: A - bd / 2, dir: 'up' }, { pos: A + B - 1.5 * bd, dir: 'up' }],
  };
}

export function unfoldZ({ A, B, C }, bd) {
  return {
    width: A + B + C - 2 * bd,
    lines: [{ pos: A - bd / 2, dir: 'up' }, { pos: A + B - 1.5 * bd, dir: 'down' }],
  };
}

export function unfoldHat({ A, H, B }, bd) {
  return {
    width: 2 * A + 2 * H + B - 4 * bd,
    lines: [
      { pos: A - bd / 2, dir: 'up' },
      { pos: A + H - 1.5 * bd, dir: 'down' },
      { pos: A + H + B - 2.5 * bd, dir: 'down' },
      { pos: A + 2 * H + B - 3.5 * bd, dir: 'up' },
    ],
  };
}

/** Короб: габарит заготовки, линии гиба и ширина бортов. */
export function unfoldBox({ L, W, H, g }, S, bd) {
  const X = L + 2 * H - 2 * bd, Y = W + 2 * H - 2 * bd;
  const a = H - bd / 2;
  const t = Math.max(0, S - bd / 2 + g);
  return { X, Y, a, t, flapX: X - 2 * a - 2 * t, flapY: Y - 2 * a - 2 * t };
}
