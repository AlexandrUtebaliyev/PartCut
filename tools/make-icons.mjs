// Рисует иконки PartCut (фланец с отверстиями) в PNG без внешних библиотек: node tools/make-icons.mjs
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'icons');
fs.mkdirSync(out, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, c]);
};

function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const SS = 3; let r = 0, g = 0, b = 0, a = 0;
      for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) {
        const q = pixel((x + (i + 0.5) / SS) / size, (y + (j + 0.5) / SS) / size);
        r += q[0] * q[3]; g += q[1] * q[3]; b += q[2] * q[3]; a += q[3];
      }
      const o = y * (size * 4 + 1) + 1 + x * 4, n = SS * SS;
      raw[o] = a ? Math.round(r / a) : 0; raw[o + 1] = a ? Math.round(g / a) : 0; raw[o + 2] = a ? Math.round(b / a) : 0; raw[o + 3] = Math.round(255 * a / n);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const BLUE = [11, 92, 173], FILL = [217, 230, 242], WHITE = [255, 255, 255];
// scale — доля холста, занятая значком; round — скругление фона (0 — на весь холст)
function icon(scale, round) {
  return (u, v) => {
    const x = u - 0.5, y = v - 0.5;
    const inBg = round === 0 || (() => {
      const hx = 0.5 - round, qx = Math.max(Math.abs(x) - hx, 0), qy = Math.max(Math.abs(y) - hx, 0);
      return Math.hypot(qx, qy) <= round;
    })();
    if (!inBg) return [0, 0, 0, 0];
    const R = 0.5 * scale * 0.82, d = Math.hypot(x, y);
    if (d <= R) {
      if (d <= R * 0.46) return [...BLUE, 1];
      for (let i = 0; i < 6; i++) {
        const t = (i + 0.5) * Math.PI / 3, hx = Math.cos(t) * R * 0.73, hy = Math.sin(t) * R * 0.73;
        if (Math.hypot(x - hx, y - hy) <= R * 0.1) return [...BLUE, 1];
      }
      return [...FILL, 1];
    }
    if (d <= R + 0.012 * scale) return [...WHITE, 1];
    return [...BLUE, 1];
  };
}

fs.writeFileSync(path.join(out, 'icon-192.png'), png(192, icon(1, 0.18)));
fs.writeFileSync(path.join(out, 'icon-512.png'), png(512, icon(1, 0.18)));
fs.writeFileSync(path.join(out, 'icon-maskable-512.png'), png(512, icon(0.72, 0)));
console.log('Иконки записаны в', out);
