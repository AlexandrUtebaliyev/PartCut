import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bendDeduction, kFromTrial, unfoldAngle, unfoldChannel, unfoldZ, unfoldHat, unfoldBox,
  defaultKTables, findKRow, kValid,
} from '../js/bend.js';

const near = (a, b, e = 0.005) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

test('вычет S3 R3 K0,42', () => near(bendDeduction(3, 3, 0.42), 5.308, 0.0005));

test('уголок', () => {
  const u = unfoldAngle({ A: 50, B: 50 }, bendDeduction(3, 3, 0.42));
  near(u.width, 94.69); near(u.lines[0].pos, 47.35);
});

test('швеллер', () => {
  const u = unfoldChannel({ A: 50, B: 100, C: 50 }, bendDeduction(3, 3, 0.42));
  near(u.width, 189.38); near(u.lines[0].pos, 47.35); near(u.lines[1].pos, 142.04);
});

test('Z-профиль: гибы в разные стороны', () => {
  const u = unfoldZ({ A: 40, B: 80, C: 40 }, bendDeduction(3, 3, 0.42));
  near(u.width, 149.38); near(u.lines[0].pos, 37.35); near(u.lines[1].pos, 112.04);
  assert.deepEqual(u.lines.map((l) => l.dir), ['up', 'down']);
});

test('корытный профиль', () => {
  const u = unfoldHat({ A: 30, H: 50, B: 80 }, bendDeduction(3, 3, 0.42));
  near(u.width, 218.77);
  [27.35, 72.04, 146.73, 191.42].forEach((v, i) => near(u.lines[i].pos, v));
  assert.deepEqual(u.lines.map((l) => l.dir), ['up', 'down', 'down', 'up']);
});

test('короб', () => {
  const bd = bendDeduction(2, 2, 0.42);
  const b = unfoldBox({ L: 200, W: 150, H: 50, g: 0.5 }, 2, bd);
  near(b.X, 292.92); near(b.Y, 242.92); near(b.a, 48.23);
  near(b.flapX, 195.0, 0.05); near(b.flapY, 145.0, 0.05);
});

test('пробный гиб даёт K = 0,422', () => {
  const { K } = kFromTrial({ S: 3, R: 3, A: 50, B: 50, Lz: 94.7 });
  near(K, 0.422, 0.0005);
  assert.ok(kValid(K));
  assert.ok(!kValid(0.6));
  assert.ok(!kValid(0));
});

test('таблица K по умолчанию и поиск строки без интерполяции', () => {
  const t = defaultKTables();
  assert.equal(t['Сталь'].length, 6);
  assert.equal(findKRow(t, 'Сталь', 3).K, 0.42);
  assert.equal(findKRow(t, 'Сталь', 7), null);
  assert.ok(findKRow(t, 'Алюминий', 8).starter);
});
