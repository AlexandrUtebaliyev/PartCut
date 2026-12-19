import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { PARTS, defaultParams } from '../js/parts.js';
import { evaluate, evalItem } from '../js/checks.js';
import { DEFAULT_MATERIALS, findMaterial } from '../js/materials.js';
import { defaultKTables } from '../js/bend.js';
import { writeDxf } from '../js/dxf-write.js';
import { parseDxf } from '../js/dxf-read.js';
import { normalizeShape, shapeBBox, shapeStats, contours } from '../js/geometry.js';
import { buildZip, buildCsv, baseFileName, uniqueNames, sanitizeName } from '../js/export.js';

const JSZip = createRequire(import.meta.url)('../vendor/jszip.min.js');
const kTables = defaultKTables();
const mat = findMaterial(DEFAULT_MATERIALS, 'Ст3сп');
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const g = (c, v) => `${c}\r\n${v}\r\n`;

test('DXF каждой детали читается обратно: площадь, длина, контуры, габарит', () => {
  for (const part of PARTS) {
    const res = evaluate(part, defaultParams(part), { material: mat, kTables });
    const back = parseDxf(writeDxf(res.shape));
    const n = normalizeShape(res.shape), b0 = shapeBBox(n), st = shapeStats(n);
    near(back.area, st.area, 0.01);
    near(back.cut, st.cut, 0.01);
    assert.equal(back.pierces, contours(n).length, part.id);
    near(back.bbox.x0, 0); near(back.bbox.y0, 0);
    near(back.bbox.x1, b0.x1); near(back.bbox.y1, b0.y1);
    assert.ok(back.exact, part.id + ' ' + back.notes.join('|'));
  }
});

test('формат DXF: R12, CRLF, латиница, слои, без нулевых линий', () => {
  const part = PARTS.find((p) => p.id === 'z');
  const res = evaluate(part, defaultParams(part), { material: mat, kTables });
  const t = writeDxf(res.shape);
  assert.ok(t.includes('AC1009'));
  assert.ok(!/[^\x00-\x7f]/.test(t));
  assert.ok(!/[^\r]\n/.test(t));
  assert.ok(t.includes('BEND_UP') && t.includes('BEND_DOWN'));
  assert.ok(/\r\n70\r\n1\r\n/.test(t));
  assert.ok(!/e[+-]\d/i.test(t));
  assert.ok(!/\r\nLINE\r\n/.test(writeDxf(res.shape, { bends: false })));
  const circ = PARTS.find((p) => p.id === 'ring');
  const rc = evaluate(circ, defaultParams(circ), { material: mat, kTables });
  assert.equal(writeDxf(rc.shape).split('\r\nCIRCLE\r\n').length - 1, 2);
});

test('чтение: отрезки соединяются в контур, единицы из $INSUNITS', () => {
  let t = g(0, 'SECTION') + g(2, 'HEADER') + g(9, '$INSUNITS') + g(70, 5) + g(0, 'ENDSEC') + g(0, 'SECTION') + g(2, 'ENTITIES');
  const line = (a, b, c, d) => g(0, 'LINE') + g(8, '0') + g(10, a) + g(20, b) + g(11, c) + g(21, d);
  t += line(0, 0, 10, 0) + line(10, 0, 10, 5) + line(10, 5, 0, 5) + line(0, 5, 0, 0) + g(0, 'ENDSEC') + g(0, 'EOF');
  const r = parseDxf(t);
  assert.equal(r.contours.length, 1);
  near(r.area, 5000);
  assert.ok(r.exact);
});

test('чтение: разрыв контура и SPLINE не дают точной массы', () => {
  let t = g(0, 'SECTION') + g(2, 'ENTITIES');
  t += g(0, 'LINE') + g(8, '0') + g(10, 0) + g(20, 0) + g(11, 10) + g(21, 0);
  t += g(0, 'SPLINE') + g(8, '0') + g(0, 'ENDSEC');
  const r = parseDxf(t);
  assert.equal(r.exact, false);
  assert.ok(r.openCount === 1 && r.unsupported.includes('SPLINE'));
  assert.ok(r.notes.some((n) => n.includes('миллиметры')));
});

test('чтение: отрезки, идущие в разном порядке и направлении', () => {
  let t = g(0, 'SECTION') + g(2, 'ENTITIES');
  const line = (a, b, c, d) => g(0, 'LINE') + g(8, '0') + g(10, a) + g(20, b) + g(11, c) + g(21, d);
  t += line(10, 5, 0, 5) + line(0, 0, 10, 0) + line(0, 5, 0, 0) + line(10, 5, 10, 0) + g(0, 'ENDSEC');
  const r = parseDxf(t);
  assert.equal(r.contours.length, 1);
  near(r.area, 50);
});

test('имена файлов', () => {
  const item = { kind: 'part', partId: 'flange', params: { ...defaultParams(PARTS[0]) }, material: '09Г2С', qty: 20 };
  assert.equal(baseFileName(item, {}), 'Фланец_D200_S10_09Г2С_20шт');
  assert.deepEqual(uniqueNames(['a', 'a', 'b', 'a']), ['a.dxf', 'a_2.dxf', 'b.dxf', 'a_3.dxf']);
  assert.equal(sanitizeName('A/B:C*?"<>|'), 'ABC');
});

test('ZIP: DXF и спецификация, CSV с BOM, запятая, итого', async () => {
  const mk = (id, over, material, qty) => {
    const part = PARTS.find((p) => p.id === id);
    return { kind: 'part', partId: id, params: { ...defaultParams(part), ...over }, material, qty };
  };
  const items = [mk('flange', {}, '09Г2С', 20), mk('angle-bent', {}, 'Ст3сп', 10), mk('flange', {}, '09Г2С', 20)];
  items[1].fixed = { R: 3, K: 0.42, starter: true };
  const env = { materials: DEFAULT_MATERIALS, kTables, customs: {}, JSZip, asBytes: true, now: new Date(2026, 11, 19, 9, 5) };
  const out = await buildZip(items, env);
  assert.equal(out.name, 'PartCut_2026-12-19_0905.zip');
  const z = await JSZip.loadAsync(out.blob);
  const names = Object.keys(z.files);
  assert.ok(names.includes('Фланец_D200_S10_09Г2С_20шт.dxf') && names.includes('Фланец_D200_S10_09Г2С_20шт_2.dxf'));
  assert.ok(names.includes('Спецификация.csv'));
  const csv = await z.file('Спецификация.csv').async('string');
  assert.ok(csv.startsWith('﻿№;Файл;Деталь;Размеры'));
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 5);
  assert.ok(lines[1].includes('1,560') && lines[1].includes(';20;'));
  assert.ok(lines[2].includes('вверх') && lines[2].includes('0,446'));
  assert.ok(lines[4].startsWith('Итого;'));
  const dxf = await z.file('Уголок_A50_B50_L200_S3_Ст3сп_10шт.dxf').async('string');
  assert.ok(dxf.includes('BEND_UP'));
});

test('ZIP: ошибка в позиции блокирует экспорт', async () => {
  const part = PARTS[0];
  const item = { kind: 'part', partId: part.id, params: { ...defaultParams(part), d: 190 }, material: 'Ст3сп', qty: 1 };
  await assert.rejects(buildZip([item], { materials: DEFAULT_MATERIALS, kTables, customs: {}, JSZip, asBytes: true }));
});

test('своя позиция из DXF считается по разбору файла', () => {
  const part = PARTS.find((p) => p.id === 'plate');
  const text = writeDxf(evaluate(part, defaultParams(part), { material: mat, kTables }).shape);
  const customs = { c1: { name: 'plita', parsed: parseDxf(text) } };
  const res = evalItem({ kind: 'custom', customId: 'c1', S: 20, material: 'Ст3сп', qty: 1 }, { materials: DEFAULT_MATERIALS, kTables, customs });
  near(res.mass, 13.797, 0.01);
  assert.equal(res.stats.pierces, 5);
});

test('CSV: числа с запятой и экранирование', () => {
  const rows = [{ item: { qty: 2, material: 'X' }, res: { mass: 1.5, stats: { cut: 1000, pierces: 3 } }, file: 'a.dxf', title: 'a;b', sizes: 'x', S: 2.5 }];
  const csv = buildCsv(rows);
  assert.ok(csv.includes('"a;b"') && csv.includes(';2,5;2;1,500;3,000;1,000;2,000;6'));
});
