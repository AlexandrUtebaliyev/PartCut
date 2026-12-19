import test from 'node:test';
import assert from 'node:assert/strict';
import {
  circle, poly, rect, roundRect, slot, contourArea, contourLength, contourBBox,
  shapeStats, massKg, relation, flatten, normalizeShape, shapeBBox,
} from '../js/geometry.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

test('круг: площадь, длина, габарит', () => {
  const c = circle(5, 5, 10);
  near(contourArea(c), Math.PI * 100);
  near(contourLength(c), 20 * Math.PI);
  assert.deepEqual(contourBBox(c), { x0: -5, y0: -5, x1: 15, y1: 15 });
});

test('прямоугольник со скруглением', () => {
  const r = roundRect(0, 0, 100, 50, 10);
  near(contourArea(r), 5000 - (4 - Math.PI) * 100);
  near(contourLength(r), 2 * (100 + 50) - 8 * 10 + 2 * Math.PI * 10);
  const bb = contourBBox(r);
  near(bb.x0, 0); near(bb.y0, 0); near(bb.x1, 100); near(bb.y1, 50);
});

test('паз вдоль X и Y', () => {
  const s = slot(0, 0, 40, 10, 'x');
  near(contourArea(s), 30 * 10 + Math.PI * 25);
  near(contourLength(s), 60 + 10 * Math.PI);
  const b = contourBBox(slot(0, 0, 40, 10, 'y'));
  near(b.y1 - b.y0, 40); near(b.x1 - b.x0, 10);
});

test('дуга против часовой и по часовой даёт верную площадь', () => {
  const ccw = poly([[0, 0], [10, 0, 1], [10, 10]]); // полукруг на гипотенузе
  const full = contourArea(ccw);
  assert.ok(full > 0);
  const cw = poly([[0, 0], [10, 10], [10, 0, -1]]);
  near(contourArea(cw), full);
});

test('дедупликация вершин', () => {
  const p = poly([[0, 0], [0, 0], [5, 0], [5, 5], [0, 5], [0, 0]]);
  assert.equal(p.length, 4);
});

test('масса и статистика контура с отверстиями', () => {
  const shape = { outer: circle(0, 0, 100), holes: [circle(0, 0, 55)] };
  const st = shapeStats(shape);
  near(st.area, Math.PI * (100 * 100 - 55 * 55));
  near(st.cut, 2 * Math.PI * 155);
  assert.equal(st.pierces, 2);
  near(massKg(1000, 10, 7.85), 0.0785);
});

test('отношения контуров: окружности', () => {
  assert.equal(relation(circle(0, 0, 10), circle(30, 0, 10)).kind, 'apart');
  near(relation(circle(0, 0, 10), circle(30, 0, 10)).gap, 10);
  assert.equal(relation(circle(0, 0, 10), circle(15, 0, 10)).kind, 'cross');
  assert.equal(relation(circle(0, 0, 10), circle(20, 0, 10)).kind, 'touch');
  const r = relation(circle(0, 0, 5), circle(0, 0, 10));
  assert.equal(r.kind, 'a_in_b'); near(r.gap, 5);
});

test('отношения контуров: круг и многоугольник', () => {
  const sq = rect(0, 0, 100, 100);
  const r = relation(circle(50, 50, 10), sq);
  assert.equal(r.kind, 'a_in_b'); near(r.gap, 40);
  assert.equal(relation(circle(5, 50, 10), sq).kind, 'cross');
  assert.equal(relation(circle(150, 50, 10), sq).kind, 'apart');
  assert.equal(relation(sq, circle(150, 50, 10)).kind, 'apart');
  assert.equal(relation(circle(10, 50, 10), sq).kind, 'touch');
});

test('отношения контуров: два многоугольника', () => {
  const a = rect(0, 0, 100, 100);
  assert.equal(relation(rect(10, 10, 20, 20), a).kind, 'a_in_b');
  near(relation(rect(10, 10, 20, 20), a).gap, 10);
  assert.equal(relation(rect(90, 90, 120, 120), a).kind, 'cross');
  assert.equal(relation(rect(110, 0, 120, 10), a).kind, 'apart');
  near(relation(rect(110, 0, 120, 10), a).gap, 10);
});

test('разбиение дуг укладывается в допуск', () => {
  const pts = flatten(circle(0, 0, 500), 0.05);
  const n = pts.length;
  const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
  assert.ok(500 - Math.hypot(mid.x, mid.y) <= 0.05 + 1e-9);
  assert.ok(n > 100);
});

test('нормализация: левый нижний угол в нуле', () => {
  const s = normalizeShape({ outer: circle(10, 20, 5), holes: [], bends: [] });
  assert.deepEqual(shapeBBox(s), { x0: 0, y0: 0, x1: 10, y1: 10 });
});
