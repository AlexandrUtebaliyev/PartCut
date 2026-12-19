import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, GALLERY, partById, defaultParams } from '../js/parts.js';
import { evaluate } from '../js/checks.js';
import { DEFAULT_MATERIALS, findMaterial } from '../js/materials.js';
import { defaultKTables } from '../js/bend.js';
import { shapeBBox, normalizeShape } from '../js/geometry.js';

const kTables = defaultKTables();
const mat = (n = '09Г2С') => findMaterial(DEFAULT_MATERIALS, n);
const run = (id, over = {}, material = '09Г2С', extra = {}) => {
  const part = partById(id);
  return evaluate(part, { ...defaultParams(part), ...over }, { material: mat(material), kTables, ...extra });
};
const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

test('26 деталей, порядок каталога без пропусков', () => {
  assert.equal(PARTS.length, 26);
  assert.equal(GALLERY.length, 26);
  assert.ok(GALLERY.every(Boolean));
  assert.equal(new Set(PARTS.map((p) => p.id)).size, 26);
});

test('контрольные значения: фланец', () => {
  const r = run('flange');
  near(r.mass, 1.560, 0.01); near(r.stats.cut, 1426.3, 0.1); assert.equal(r.stats.pierces, 10);
  assert.equal(r.hasError, false);
});

test('контрольные значения: косынка', () => {
  const r = run('gusset', { S: 8 }, 'Ст3сп');
  near(r.mass, 0.870, 0.01); near(r.stats.cut, 512.1, 0.1); assert.equal(r.stats.pierces, 1);
});

test('контрольные значения: опорная плита', () => {
  const r = run('plate', { S: 20 }, 'Ст3сп');
  near(r.mass, 13.797, 0.01); near(r.stats.cut, 1526.7, 0.1); assert.equal(r.stats.pierces, 5);
});

test('контрольные значения: проушина', () => {
  const r = run('lug', { S: 16 });
  near(r.mass, 0.818, 0.01); near(r.stats.cut, 426.2, 0.1); assert.equal(r.stats.pierces, 2);
});

test('контрольные значения: уголок гнутый', () => {
  const r = run('angle-bent', {}, 'Ст3сп');
  near(r.mass, 0.446, 0.01); near(r.stats.cut, 589.4, 0.1); assert.equal(r.stats.pierces, 1);
  assert.equal(r.shape.bends.length, 1);
  near(r.shape.bends[0].x1, 47.35, 0.005);
});

test('короб: габарит, линии и ширина бортов', () => {
  const r = run('box', { S: 2 }, 'Ст3сп');
  const b = shapeBBox(r.shape);
  near(b.x1 - b.x0, 292.92, 0.005); near(b.y1 - b.y0, 242.92, 0.005);
  near(r.shape.bends[0].y1, 48.23, 0.005);
  const lenX = Math.abs(r.shape.bends[0].x2 - r.shape.bends[0].x1);
  const lenY = Math.abs(r.shape.bends[2].y2 - r.shape.bends[2].y1);
  near(lenX, 195.0, 0.05); near(lenY, 145.0, 0.05);
  assert.equal(r.hasError, false);
});

test('все 26 деталей строятся без ошибок со значениями по умолчанию', () => {
  for (const part of PARTS) {
    const r = evaluate(part, defaultParams(part), { material: mat('Ст3сп'), kTables });
    assert.ok(r.shape, part.id);
    assert.equal(r.hasError, false, `${part.id}: ${JSON.stringify(r.messages)}`);
    assert.ok(r.mass > 0, part.id);
    const d = part.dims(defaultParams(part), r.ctx);
    assert.ok(d.length > 0, part.id);
    const n = normalizeShape(r.shape), b = shapeBBox(n);
    near(b.x0, 0, 1e-9); near(b.y0, 0, 1e-9);
  }
});

test('наименьшие и наибольшие значения не роняют построение', () => {
  for (const part of PARTS) {
    for (const pick of ['min', 'max']) {
      const p = Object.fromEntries(part.params.map((q) => [q.id, q.type === 'enum' ? q.def : q[pick]]));
      const r = evaluate(part, p, { material: mat('Ст3сп'), kTables });
      assert.ok(r.shape, `${part.id} ${pick}`);
      part.dims(p, r.ctx);
      if (part.section) part.section(p, r.ctx);
    }
  }
});

test('проверки: перемычка меньше толщины — предупреждение', () => {
  const r = run('flange', { D: 200, d: 110, P: 160, h: 18, S: 12 });
  assert.equal(r.hasError, false);
  const w = r.messages.find((m) => m.level === 'warn');
  assert.ok(w && w.msg.startsWith('Перемычка 11 мм меньше толщины листа 12 мм'), JSON.stringify(r.messages));
});

test('проверки: пересечение контуров и размер вне пределов — ошибки', () => {
  assert.equal(run('flange', { d: 190 }).hasError, true);
  assert.equal(run('flange', { D: 5000 }).hasError, true);
  assert.equal(run('flange', { D: null }).hasError, true);
  assert.equal(run('flange', { D: NaN }).hasError, true);
  assert.equal(run('plate', { a: 10, h: 26 }).hasError, true);
});

test('проверки: нет строки K для толщины — ошибка со ссылкой', () => {
  const r = run('angle-bent', { S: 7 });
  assert.equal(r.hasError, true);
  assert.ok(r.messages[0].link);
});

test('проверки гибки: полки и близкие гибы', () => {
  assert.equal(run('angle-bent', { A: 6 }).hasError, true);
  const w = run('angle-bent', { A: 12 });
  assert.equal(w.hasError, false);
  assert.ok(w.messages.some((m) => m.level === 'warn' && m.msg.includes('матрице')));
  assert.equal(run('channel', { B: 11 }).hasError, true);
  const z = run('z', { B: 30 });
  assert.ok(z.messages.some((m) => m.level === 'warn' && m.msg.includes('Близкие гибы')));
  const h = run('hat', { H: 30 });
  assert.ok(h.messages.some((m) => m.msg.includes('Близкие гибы')));
});

test('ложемент: ошибки H ≤ t и узкая полка', () => {
  assert.equal(run('saddle', { H: 40 }).hasError, true);
  assert.equal(run('saddle', { A: 116 }).hasError, true);
  const r = run('saddle', { H: 60 });
  assert.equal(r.hasError, false);
});

test('изменение K меняет развёртку', () => {
  const k2 = defaultKTables();
  k2['Ст3сп'] = k2['Сталь'];
  k2['Сталь'].find((x) => x.S === 3).K = 0.3;
  const part = partById('angle-bent');
  const a = evaluate(part, defaultParams(part), { material: mat('Ст3сп'), kTables });
  const b = evaluate(part, defaultParams(part), { material: mat('Ст3сп'), kTables: k2 });
  assert.ok(Math.abs(a.shape.meta.width - b.shape.meta.width) > 0.1);
});

test('отверстия: фланец n = 0 даёт кольцо', () => {
  const r = run('flange', { n: 0 });
  assert.equal(r.stats.pierces, 2);
});

test('косынка с отверстиями: угловое отверстие одно', () => {
  const r = run('gusset-holes');
  assert.equal(r.shape.holes.length, 3);
  const r1 = run('gusset-holes', { n: 1 });
  assert.equal(r1.shape.holes.length, 1);
});

test('косынка при c = 0 и f = 0 убирает совпадающие вершины', () => {
  const r = run('gusset', { c: 0, f: 0 });
  assert.equal(r.shape.outer.length, 3);
});
