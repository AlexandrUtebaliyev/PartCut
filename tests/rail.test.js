import test from 'node:test';
import assert from 'node:assert/strict';
import { RAILS, RAIL_TYPES, railOutline } from '../js/rail.js';
import { poly, contourArea, contourBBox, flatten } from '../js/geometry.js';

// допустимое расхождение площади с таблицей 2 ГОСТ Р 53866-2010, %: КР70 и КР140 описаны в js/rail.js
const TOL = { 'Р50': 0.3, 'Р65': 0.3, 'КР70': 2, 'КР80': 0.3, 'КР100': 0.3, 'КР120': 0.3, 'КР140': 1 };

function centroidY(c) {
  const f = flatten(c, 0.01);
  let a = 0, cy = 0;
  for (let i = 0; i < f.length; i++) {
    const p = f[i], q = f[(i + 1) % f.length], cr = p.x * q.y - q.x * p.y;
    a += cr; cy += (p.y + q.y) * cr;
  }
  return cy / (3 * a);
}

for (const t of RAIL_TYPES) {
  test(`рельс ${t}: габарит, площадь и центр тяжести по ГОСТ Р 53866-2010`, () => {
    const g = RAILS[t], c = poly(railOutline(t));
    const bb = contourBBox(c);
    assert.ok(Math.abs(bb.x1 - bb.x0 - g.b2) < 1e-6 && Math.abs(bb.y1 - bb.y0 - g.h) < 1e-6, 'габарит b2 × h');
    const area = contourArea(c) / 100;
    assert.ok(Math.abs(area / g.area - 1) * 100 < TOL[t], `площадь ${area.toFixed(2)} см², в таблице ${g.area}`);
    assert.ok(Math.abs(centroidY(c) / 10 - g.y1) < 0.1, `Y1 ${(centroidY(c) / 10).toFixed(2)} см, в таблице ${g.y1}`);
    assert.ok(area > 0, 'контур против часовой');
  });
}
