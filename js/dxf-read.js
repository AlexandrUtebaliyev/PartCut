// Чтение DXF: LINE, ARC, CIRCLE, LWPOLYLINE, POLYLINE. Содержимое файла — только данные.
import {
  poly, contourArea, contourLength, contourBBox, unionBBox, relation, mapContour,
} from './geometry.js';

const JOIN_TOL = 0.05;
const SUPPORTED = new Set(['LINE', 'ARC', 'CIRCLE', 'LWPOLYLINE', 'POLYLINE']);
const SKIP_TYPES = new Set(['VERTEX', 'SEQEND', 'ENDSEC', 'EOF', 'SECTION']);

const UNITS = {
  1: 25.4, 2: 304.8, 3: 1609344, 4: 1, 5: 10, 6: 1000, 7: 1e6, 8: 2.54e-5, 9: 0.0254, 10: 914.4,
  13: 0.001, 14: 100, 15: 1e4, 16: 1e5,
};

function tokenize(text) {
  const lines = text.split(/\r\n|\n|\r/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) continue;
    pairs.push([code, lines[i + 1].trim()]);
  }
  return pairs;
}

function readHeader(pairs) {
  const h = {};
  let inHeader = false, key = null;
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0 && v === 'SECTION' && pairs[i + 1] && pairs[i + 1][1] === 'HEADER') { inHeader = true; continue; }
    if (inHeader && c === 0 && v === 'ENDSEC') break;
    if (!inHeader) continue;
    if (c === 9) key = v;
    else if (key && (c === 70 || c === 1)) { h[key] = v; key = null; }
  }
  return h;
}

/** Список сущностей раздела ENTITIES: { type, layer, codes: [[code, value], ...] }. */
function readEntities(pairs) {
  const out = [];
  let inEnt = false, cur = null;
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0 && v === 'SECTION') {
      const next = pairs[i + 1];
      inEnt = !!next && next[0] === 2 && next[1] === 'ENTITIES';
      cur = null;
      continue;
    }
    if (!inEnt) continue;
    if (c === 0) {
      if (v === 'ENDSEC') break;
      cur = { type: v, layer: '', codes: [] };
      out.push(cur);
    } else if (cur) {
      if (c === 8) cur.layer = v;
      cur.codes.push([c, v]);
    }
  }
  return out;
}

const getNum = (e, code, def = 0) => {
  const hit = e.codes.find((x) => x[0] === code);
  return hit ? parseFloat(hit[1]) : def;
};

function lwVertices(e) {
  const verts = [];
  let cur = null;
  for (const [c, v] of e.codes) {
    if (c === 10) { cur = { x: parseFloat(v), y: 0, bulge: 0 }; verts.push(cur); }
    else if (c === 20 && cur) cur.y = parseFloat(v);
    else if (c === 42 && cur) cur.bulge = parseFloat(v);
  }
  return verts;
}

/** Собирает сущности, приводя POLYLINE и её VERTEX к одному объекту. */
function groupPolylines(entities) {
  const out = [];
  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    if (e.type !== 'POLYLINE') { if (!SKIP_TYPES.has(e.type)) out.push(e); continue; }
    const verts = [];
    let j = i + 1;
    while (j < entities.length && entities[j].type !== 'SEQEND') {
      const vx = entities[j];
      if (vx.type === 'VERTEX') {
        const flags = getNum(vx, 70, 0);
        if (!(flags & 16)) verts.push({ x: getNum(vx, 10), y: getNum(vx, 20), bulge: getNum(vx, 42, 0) });
      }
      j++;
    }
    out.push({ ...e, verts });
    i = j;
  }
  return out;
}

/** Цепочка отрезков → контуры. Отрезок: { a:{x,y}, b:{x,y}, bulge }. */
function joinSegments(segs) {
  const used = new Array(segs.length).fill(false);
  const closed = [], open = [];
  const near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) <= JOIN_TOL;
  const flip = (s) => ({ a: s.b, b: s.a, bulge: -s.bulge });
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const chain = [segs[i]];
    const find = (point) => {
      for (let k = 0; k < segs.length; k++) {
        if (used[k]) continue;
        if (near(segs[k].a, point)) { used[k] = true; return segs[k]; }
        if (near(segs[k].b, point)) { used[k] = true; return flip(segs[k]); }
      }
      return null;
    };
    const closedNow = () => chain.length > 1 && near(chain[chain.length - 1].b, chain[0].a);
    while (!closedNow()) {
      const nx = find(chain[chain.length - 1].b);
      if (!nx) break;
      chain.push(nx);
    }
    while (!closedNow()) {
      const pv = find(chain[0].a);
      if (!pv) break;
      chain.unshift(flip(pv));
    }
    const isClosed = closedNow();
    if (isClosed) {
      closed.push(poly(chain.map((s) => [s.a.x, s.a.y, s.bulge])));
    } else open.push(chain);
  }
  return { closed, open };
}

function arcToSeg(e) {
  const cx = getNum(e, 10), cy = getNum(e, 20), r = getNum(e, 40);
  const a0 = getNum(e, 50) * Math.PI / 180;
  let sweep = (getNum(e, 51) - getNum(e, 50)) * Math.PI / 180;
  while (sweep <= 0) sweep += 2 * Math.PI;
  const a1 = a0 + sweep;
  return {
    a: { x: cx + r * Math.cos(a0), y: cy + r * Math.sin(a0) },
    b: { x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1) },
    bulge: Math.tan(sweep / 4),
    full: sweep >= 2 * Math.PI - 1e-9,
  };
}

/**
 * Разбор DXF.
 * Возвращает { contours, area, cut, pierces, bbox, exact, notes, unsupported, openCount, units, bendLines }.
 */
export function parseDxf(text) {
  const pairs = tokenize(text);
  const header = readHeader(pairs);
  const notes = [];
  let factor = 1, assumed = false;
  const insunits = header.$INSUNITS !== undefined ? parseInt(header.$INSUNITS, 10) : 0;
  if (insunits && UNITS[insunits]) {
    factor = UNITS[insunits];
    if (factor !== 1) notes.push(`Единицы файла пересчитаны в мм (коэффициент ${String(factor).replace('.', ',')})`);
  } else {
    assumed = true;
    notes.push('В файле нет единиц измерения ($INSUNITS), приняты миллиметры');
  }

  const entities = groupPolylines(readEntities(pairs));
  const unsupportedSet = new Set();
  const segs = [], contours = [];
  let bendLines = 0;
  for (const e of entities) {
    if (/^BEND/i.test(e.layer)) { bendLines++; continue; }
    if (!SUPPORTED.has(e.type)) { unsupportedSet.add(e.type); continue; }
    if (e.type === 'LINE') {
      segs.push({ a: { x: getNum(e, 10), y: getNum(e, 20) }, b: { x: getNum(e, 11), y: getNum(e, 21) }, bulge: 0 });
    } else if (e.type === 'ARC') {
      const sg = arcToSeg(e);
      if (sg.full) contours.push({ cx: getNum(e, 10), cy: getNum(e, 20), r: getNum(e, 40) });
      else segs.push(sg);
    } else if (e.type === 'CIRCLE') {
      contours.push({ cx: getNum(e, 10), cy: getNum(e, 20), r: getNum(e, 40) });
    } else {
      const verts = e.type === 'LWPOLYLINE' ? lwVertices(e) : e.verts;
      const flags = getNum(e, 70, 0);
      if (e.type === 'POLYLINE' && (flags & (8 | 16 | 64))) { unsupportedSet.add('POLYLINE (3D)'); continue; }
      if (verts.length < 2) continue;
      if (flags & 1) contours.push(poly(verts.map((v) => [v.x, v.y, v.bulge])));
      else {
        for (let i = 0; i < verts.length - 1; i++) segs.push({ a: verts[i], b: verts[i + 1], bulge: verts[i].bulge });
      }
    }
  }
  const joined = joinSegments(segs.filter((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) > 1e-9 || s.bulge));
  const scale = (c) => mapContour(c, (x, y) => [x * factor, y * factor]);
  const all = [...contours, ...joined.closed]
    .filter((c) => !(Array.isArray(c) && c.length < 2))
    .map((c) => (factor === 1 ? c : (c.r !== undefined ? { cx: c.cx * factor, cy: c.cy * factor, r: c.r * factor } : scale(c))));

  // вложенность по чётности: глубина чётная — материал, нечётная — отверстие
  let area = 0;
  const depth = all.map((c, i) => all.reduce((n, o, j) => (j !== i && relation(c, o).kind === 'a_in_b' ? n + 1 : n), 0));
  all.forEach((c, i) => { area += (depth[i] % 2 === 0 ? 1 : -1) * contourArea(c); });
  const cut = all.reduce((s, c) => s + contourLength(c), 0);
  const unsupported = [...unsupportedSet];
  const openCount = joined.open.length;
  if (openCount) notes.push(`Не замкнуто контуров: ${openCount}. Масса и рез приблизительные`);
  if (unsupported.length) notes.push(`Не поддерживаются объекты: ${unsupported.join(', ')}. Масса и рез приблизительные`);
  if (!all.length) notes.push('В файле не найдено замкнутых контуров');
  if (bendLines) notes.push(`Линии гиба (слои BEND_*) не учитываются в резе: ${bendLines}`);
  return {
    contours: all, depth, area, cut, pierces: all.length,
    bbox: all.length ? unionBBox(all.map(contourBBox)) : { x0: 0, y0: 0, x1: 0, y1: 0 },
    exact: all.length > 0 && !openCount && !unsupported.length,
    notes, unsupported, openCount, units: { code: insunits, factor, assumed }, bendLines,
  };
}
