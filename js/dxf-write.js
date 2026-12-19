// Запись DXF R12 (AC1009): CIRCLE, замкнутые POLYLINE с bulge, линии гиба на своих слоях.
import { isCircle, normalizeShape, shapeBBox, poly } from './geometry.js';

export const LAYERS = {
  CUT: { color: 7 },
  BEND_UP: { color: 1 },
  BEND_DOWN: { color: 5 },
};

/** Число с точкой, без экспоненты и без «-0». */
function num(x, digits = 6) {
  let s = (Math.abs(x) < 0.5 * Math.pow(10, -digits) ? 0 : x).toFixed(digits);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '.0');
  else s += '.0';
  return s;
}

/**
 * shape: { outer, holes, bends }. Контуры сдвигаются так, чтобы
 * левый нижний угол габарита лежал в (0,0).
 * opts.bends — писать ли линии гиба (по умолчанию да).
 */
export function writeDxf(shapeIn, opts = {}) {
  const withBends = opts.bends !== false;
  const shape = normalizeShape(shapeIn);
  const box = shapeBBox(shape);
  const L = [];
  const g = (code, value) => { L.push(String(code), String(value)); };

  // HEADER
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$INSUNITS'); g(70, 4);
  g(9, '$EXTMIN'); g(10, num(box.x0)); g(20, num(box.y0)); g(30, '0.0');
  g(9, '$EXTMAX'); g(10, num(box.x1)); g(20, num(box.y1)); g(30, '0.0');
  g(0, 'ENDSEC');

  // TABLES
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1);
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, '0.0');
  g(0, 'ENDTAB');
  const layers = Object.entries(LAYERS);
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, layers.length);
  for (const [name, { color }] of layers) {
    g(0, 'LAYER'); g(2, name); g(70, 0); g(62, color); g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'BLOCKS'); g(0, 'ENDSEC');

  // ENTITIES
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const contour = (c) => {
    if (isCircle(c)) {
      g(0, 'CIRCLE'); g(8, 'CUT'); g(10, num(c.cx)); g(20, num(c.cy)); g(30, '0.0'); g(40, num(c.r));
      return;
    }
    g(0, 'POLYLINE'); g(8, 'CUT'); g(66, 1); g(10, '0.0'); g(20, '0.0'); g(30, '0.0'); g(70, 1);
    for (const v of c) {
      g(0, 'VERTEX'); g(8, 'CUT'); g(10, num(v.x)); g(20, num(v.y)); g(30, '0.0');
      if (v.bulge) g(42, num(v.bulge, 10));
    }
    g(0, 'SEQEND'); g(8, 'CUT');
  };
  contour(shape.outer);
  for (const h of shape.holes || []) contour(h);
  if (withBends) {
    const seen = new Set();
    for (const b of shape.bends || []) {
      if (Math.hypot(b.x2 - b.x1, b.y2 - b.y1) < 1e-6) continue;
      const key = [b.x1, b.y1, b.x2, b.y2, b.dir].map((v) => (typeof v === 'number' ? v.toFixed(5) : v)).join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      g(0, 'LINE'); g(8, b.dir === 'down' ? 'BEND_DOWN' : 'BEND_UP');
      g(10, num(b.x1)); g(20, num(b.y1)); g(30, '0.0'); g(11, num(b.x2)); g(21, num(b.y2)); g(31, '0.0');
    }
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return L.join('\r\n') + '\r\n';
}

export { poly };
