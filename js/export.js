// ZIP с DXF и спецификацией.
import { writeDxf } from './dxf-write.js';
import { evalItem } from './checks.js';
import { partById, f1 } from './parts.js';

const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/g;

export function sanitizeName(s) {
  return String(s).replace(FORBIDDEN, '').replace(/\s+/g, '_').replace(/[. ]+$/g, '').replace(/^_+/, '') || 'detal';
}

const numName = (x) => String(Math.round(x * 100) / 100);

/** Имя файла без расширения: Фланец_D200_S10_09Г2С_20шт */
export function baseFileName(item, customs) {
  if (item.kind === 'custom') {
    const c = customs[item.customId];
    return sanitizeName(`${c ? c.name : 'Свой_DXF'}_S${numName(item.S)}_${item.material}_${item.qty}шт`);
  }
  const part = partById(item.partId), p = item.params;
  const dims = part.fileKeys.map((k) => (typeof p[k] === 'string' ? p[k] : `${k}${numName(p[k])}`)).join('_');
  return sanitizeName(`${part.file}_${dims}_S${numName(p.S)}_${item.material}_${item.qty}шт`);
}

/** Повторяющиеся имена получают _2, _3. */
export function uniqueNames(bases, ext = '.dxf') {
  const used = new Map();
  return bases.map((b) => {
    const n = (used.get(b) || 0) + 1;
    used.set(b, n);
    return n === 1 ? b + ext : `${b}_${n}${ext}`;
  });
}

const comma = (x, d) => Number(x).toFixed(d).replace('.', ',');
const cell = (v) => {
  const s = String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function bendText(res) {
  const m = res.shape && res.shape.meta;
  if (!m) return '';
  if (m.boxLines) return `заготовка ${f1(m.X)}×${f1(m.Y)}; 4 гиба вверх на ${f1(m.a)} от края`;
  const lines = m.lines.map((l) => `${f1(l.pos)} ${l.dir === 'down' ? 'вниз' : 'вверх'}`).join(', ');
  const L = res.shape.bends[0] ? res.shape.bends[0].y2 : 0;
  return `заготовка ${f1(m.width)}×${f1(L)}; гибы: ${lines}`;
}

export function itemSizes(item, res) {
  if (item.kind === 'custom') return `${res.exact ? '' : 'приблизительно; '}свой DXF`;
  const t = bendText(res);
  return partById(item.partId).size(item.params) + (t ? '; ' + t : '');
}

export function itemTitle(item, customs) {
  if (item.kind === 'custom') return (customs[item.customId] || {}).name || 'Свой DXF';
  return partById(item.partId).name;
}

const HEAD = ['№', 'Файл', 'Деталь', 'Размеры', 'Материал', 'S, мм', 'Количество, шт.', 'Масса 1 шт., кг',
  'Масса всего, кг', 'Рез 1 шт., м', 'Рез всего, м', 'Врезки всего'];

/** Спецификация: UTF-8 с BOM, разделитель «;», десятичная запятая. */
export function buildCsv(rows) {
  const lines = [HEAD.map(cell).join(';')];
  let q = 0, m = 0, c = 0, pz = 0;
  rows.forEach((r, i) => {
    const mass = r.res.mass, cut = r.res.stats.cut / 1000, pierces = r.res.stats.pierces * r.item.qty;
    q += r.item.qty; m += mass * r.item.qty; c += cut * r.item.qty; pz += pierces;
    const s = String(Math.round(r.S * 100) / 100).replace('.', ',');
    lines.push([i + 1, r.file, r.title, r.sizes, r.item.material, s, r.item.qty, comma(mass, 3),
      comma(mass * r.item.qty, 3), comma(cut, 3), comma(cut * r.item.qty, 3), pierces].map(cell).join(';'));
  });
  lines.push(['Итого', '', '', '', '', '', q, '', comma(m, 3), '', comma(c, 3), pz].map(cell).join(';'));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export function zipName(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `PartCut_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}.zip`;
}

/**
 * env: { materials, kTables, coef, customs, bendsInDxf, JSZip, loadCustom(id) → Uint8Array|null, now, asBytes }.
 * Возвращает { blob, name, files, csv }.
 */
export async function buildZip(items, env) {
  const names = uniqueNames(items.map((it) => baseFileName(it, env.customs)));
  const zip = new env.JSZip();
  const rows = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i], res = evalItem(item, env);
    if (res.hasError) {
      throw new Error(`Позиция ${i + 1} содержит ошибку: ${(res.messages.find((m) => m.level === 'error') || {}).msg}`);
    }
    if (item.kind === 'custom') {
      const bytes = await env.loadCustom(item.customId);
      if (!bytes) throw new Error(`Не найден исходный файл позиции ${i + 1}`);
      zip.file(names[i], bytes);
    } else {
      zip.file(names[i], writeDxf(res.shape, { bends: env.bendsInDxf !== false }));
    }
    rows.push({
      item, res, file: names[i], title: itemTitle(item, env.customs), sizes: itemSizes(item, res),
      S: item.kind === 'custom' ? item.S : item.params.S,
    });
  }
  const csv = buildCsv(rows);
  zip.file('Спецификация.csv', csv);
  const data = await zip.generateAsync({ type: env.asBytes ? 'uint8array' : 'blob', compression: 'DEFLATE' });
  return { blob: data, name: zipName(env.now), files: [...names, 'Спецификация.csv'], csv };
}
