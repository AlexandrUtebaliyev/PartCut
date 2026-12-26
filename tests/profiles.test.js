import test from 'node:test';
import assert from 'node:assert/strict';
import { PROFILE_KINDS, profileOutline } from '../js/profiles.js';
import { poly, contourArea, contourBBox } from '../js/geometry.js';
import { partById, defaultParams } from '../js/parts.js';
import { problems } from './sketch.test.js';

const PART = { ibeam: 'ibeam', channel: 'channel-section', angle: 'angle-section' };

for (const [kind, K] of Object.entries(PROFILE_KINDS)) {
  test(`${K.gost}: масса 1 м по контуру совпадает с сортаментом (до 1 %), габарит и эскиз`, () => {
    const part = partById(PART[kind]), bad = [];
    for (const [name, g] of Object.entries(K.table)) {
      const c = poly(profileOutline(kind, name)), a = contourArea(c);
      const kg = a * 1e-6 * 7850;
      if (Math.abs(kg / g.mass - 1) > 0.01) bad.push(`${name}: ${kg.toFixed(2)} кг/м, в сортаменте ${g.mass}`);
      const bb = contourBBox(c);
      const h = g.h || g.b;
      if (Math.abs(bb.x1 - bb.x0 - g.b) > 1e-6 || Math.abs(bb.y1 - bb.y0 - h) > 1e-6) bad.push(`${name}: габарит ${bb.x1 - bb.x0}×${bb.y1 - bb.y0}`);
      const p = { ...defaultParams(part), type: name };
      const { out } = problems(part, p);
      out.forEach((m) => bad.push(`${name}: эскиз — ${m}`));
    }
    assert.equal(bad.length, 0, '\n' + bad.join('\n'));
  });
}
