import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, defaultParams } from '../js/parts.js';
import { evaluate } from '../js/checks.js';
import { DEFAULT_MATERIALS, findMaterial } from '../js/materials.js';
import { defaultKTables } from '../js/bend.js';
import { layoutSketch, sketchModel, FS } from '../js/dims.js';

const kTables = defaultKTables();
const mat = findMaterial(DEFAULT_MATERIALS, 'Ст3сп');
const hit = (a, b, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;

export function problems(part, p, width = 358, height = 270) {
  const res = evaluate(part, p, { material: mat, kTables });
  const model = sketchModel(part, p, res);
  const sk = layoutSketch(model, { width, height });
  const out = [];
  const L = sk.labels, vb = sk.viewBox;
  for (let i = 0; i < L.length; i++) {
    const a = L[i];
    if (a.x0 < vb.x0 - 0.5 || a.x1 > vb.x1 + 0.5 || a.y0 < vb.y0 - 0.5 || a.y1 > vb.y1 + 0.5) out.push(`«${a.text}» за пределами эскиза`);
    for (let j = i + 1; j < L.length; j++) if (hit(a, L[j])) out.push(`«${a.text}» налезает на «${L[j].text}»`);
    const inside = sk.pts.find((q) => q.x > a.x0 && q.x < a.x1 && q.y > a.y0 && q.y < a.y1);
    if (inside) out.push(`«${a.text}» лежит на контуре`);
  }
  if (sk.width > width + 1) out.push(`ширина ${sk.width} больше ${width}`);
  if (sk.height > height + 1) out.push(`высота ${sk.height} больше ${height}`);
  const dims = part.dims(p, res.ctx).concat(part.section ? part.section(p, res.ctx).dims : []);
  for (const d of dims) if (!L.some((l) => l.text === d.label)) out.push(`нет буквы «${d.label}»`);
  return { out, sk, res };
}

const variants = (part) => {
  const mk = (pick) => Object.fromEntries(part.params.map((q) => [q.id, q.type === 'enum' ? q.def : q[pick]]));
  return { 'по умолчанию': defaultParams(part), 'наименьшие': mk('min'), 'наибольшие': mk('max') };
};

test('эскиз: буквы всех размеров есть, не налезают друг на друга и на контур (390 px)', () => {
  const bad = [];
  for (const part of PARTS) {
    for (const [name, p] of Object.entries(variants(part))) {
      const { out } = problems(part, p);
      out.forEach((m) => bad.push(`${part.id} / ${name}: ${m}`));
    }
  }
  assert.equal(bad.length, 0, '\n' + bad.join('\n'));
});

test('эскиз: размер шрифта не меньше 14 px', () => assert.ok(FS >= 14));
