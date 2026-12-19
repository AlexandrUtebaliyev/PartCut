// Хранение: заказ, настройки, таблицы K и последние размеры — в localStorage,
// свои DXF — в IndexedDB. Всё чтение защищено: хранилище может быть недоступно.
import { DEFAULT_MATERIALS } from './materials.js';
import { defaultKTables } from './bend.js';
import { DEFAULT_COEF } from './checks.js';
import { parseDxf } from './dxf-read.js';
import { PARTS, defaultParams } from './parts.js';

const K = { order: 'partcut.order', settings: 'partcut.settings', k: 'partcut.k', last: 'partcut.last' };
const DB_NAME = 'partcut', DB_STORE = 'customs';
export const BACKUP_VERSION = 1;

const mem = {};
const ls = (() => { try { return window.localStorage; } catch { return null; } })();

function read(key, fallback) {
  try {
    const raw = ls ? ls.getItem(key) : mem[key];
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function write(key, value) {
  const raw = JSON.stringify(value);
  try { if (ls) ls.setItem(key, raw); else mem[key] = raw; } catch { mem[key] = raw; }
}

const listeners = new Set();
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn());

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export { uid };

// ---------- состояние ----------

export const state = {
  order: [], settings: null, kTables: null, last: {}, customs: {},
};

function defaultSettings() {
  return { materials: DEFAULT_MATERIALS.map((m) => ({ ...m })), coef: { ...DEFAULT_COEF }, bendsInDxf: true };
}

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function cleanSettings(s) {
  const d = defaultSettings();
  if (!s || typeof s !== 'object') return d;
  const materials = Array.isArray(s.materials)
    ? s.materials.filter((m) => m && typeof m.name === 'string' && m.name.trim() && num(m.density, 0) > 0)
      .map((m) => ({ name: m.name.trim(), density: m.density, group: ['Сталь', 'Нержавейка', 'Алюминий'].includes(m.group) ? m.group : 'Сталь' }))
    : d.materials;
  const coef = { ...d.coef };
  if (s.coef) for (const k of Object.keys(coef)) if (num(s.coef[k], -1) >= 0) coef[k] = s.coef[k];
  return { materials: materials.length ? materials : d.materials, coef, bendsInDxf: s.bendsInDxf !== false };
}

function cleanK(t) {
  const d = defaultKTables();
  if (!t || typeof t !== 'object') return d;
  for (const g of Object.keys(d)) {
    if (!Array.isArray(t[g])) continue;
    const rows = t[g].filter((r) => r && num(r.S, 0) > 0 && num(r.R, -1) >= 0 && num(r.K, 0) > 0 && r.K <= 0.5)
      .map((r) => ({ S: r.S, R: r.R, K: r.K, starter: !!r.starter }));
    d[g] = rows.sort((a, b) => a.S - b.S);
  }
  return d;
}

function cleanItem(it) {
  if (!it || typeof it !== 'object') return null;
  const base = { uid: typeof it.uid === 'string' ? it.uid : uid(), qty: Math.max(1, Math.min(999, Math.round(num(it.qty, 1)))), material: String(it.material || '') };
  if (it.kind === 'custom') {
    if (typeof it.customId !== 'string') return null;
    return { ...base, kind: 'custom', customId: it.customId, S: num(it.S, 0) };
  }
  const part = PARTS.find((p) => p.id === it.partId);
  if (!part || !it.params) return null;
  const params = { ...defaultParams(part) };
  for (const q of part.params) if (q.id in it.params && (q.type === 'enum' ? typeof it.params[q.id] === 'string' : typeof it.params[q.id] === 'number')) params[q.id] = it.params[q.id];
  const item = { ...base, kind: 'part', partId: part.id, params };
  if (it.fixed && num(it.fixed.R, -1) >= 0 && num(it.fixed.K, 0) > 0) item.fixed = { R: it.fixed.R, K: it.fixed.K, starter: !!it.fixed.starter };
  return item;
}

export function loadState() {
  state.settings = cleanSettings(read(K.settings, null));
  state.kTables = cleanK(read(K.k, null));
  state.order = (read(K.order, []) || []).map(cleanItem).filter(Boolean);
  state.last = read(K.last, {}) || {};
}

export const saveOrder = () => { write(K.order, state.order); emit(); };
export const saveSettings = () => { write(K.settings, state.settings); emit(); };
export const saveK = () => { write(K.k, state.kTables); emit(); };

export function rememberLast(partId, params, material, qty) {
  state.last[partId] = { params, material, qty };
  write(K.last, state.last);
}

export function getLast(part) {
  const l = state.last[part.id];
  if (!l || !l.params) return null;
  const params = { ...defaultParams(part) };
  for (const q of part.params) {
    const v = l.params[q.id];
    if (q.type === 'enum' ? typeof v === 'string' : (typeof v === 'number' && Number.isFinite(v))) params[q.id] = v;
  }
  return { params, material: l.material, qty: Math.max(1, Math.min(999, num(l.qty, 1))) };
}

// ---------- IndexedDB: свои DXF ----------

let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB недоступна')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(DB_STORE, mode);
    const r = fn(t.objectStore(DB_STORE));
    t.oncomplete = () => resolve(r && r.result);
    t.onerror = () => reject(t.error);
  });
};

const decode = (bytes) => new TextDecoder('utf-8').decode(bytes);

function hydrate(rec) {
  return { id: rec.id, name: rec.name, bytes: rec.bytes, parsed: parseDxf(decode(rec.bytes)) };
}

export async function loadCustoms() {
  state.customs = {};
  try {
    const all = await tx('readonly', (s) => s.getAll());
    for (const rec of all || []) state.customs[rec.id] = hydrate(rec);
  } catch { /* хранилище недоступно — свои DXF живут до закрытия страницы */ }
}

export async function saveCustom(name, bytes) {
  const rec = { id: uid(), name, bytes };
  state.customs[rec.id] = hydrate(rec);
  try { await tx('readwrite', (s) => s.put(rec)); } catch { /* только в памяти */ }
  emit();
  return rec.id;
}

export async function renameCustom(id, name) {
  const c = state.customs[id];
  if (!c) return;
  c.name = name;
  try { await tx('readwrite', (s) => s.put({ id, name, bytes: c.bytes })); } catch { /* ignore */ }
}

export async function deleteCustom(id) {
  delete state.customs[id];
  try { await tx('readwrite', (s) => s.delete(id)); } catch { /* ignore */ }
  emit();
}

export const loadCustomBytes = async (id) => (state.customs[id] ? state.customs[id].bytes : null);

/** Удаляет из памяти свои DXF, на которые не ссылается ни одна позиция заказа. */
export async function pruneCustoms(keepExtra = []) {
  const used = new Set([...state.order.filter((i) => i.kind === 'custom').map((i) => i.customId), ...keepExtra]);
  for (const id of Object.keys(state.customs)) if (!used.has(id)) await deleteCustom(id);
}

// ---------- резервная копия ----------

const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export function exportBackup() {
  return JSON.stringify({
    app: 'PartCut', version: BACKUP_VERSION, saved: new Date().toISOString(),
    order: state.order, settings: state.settings, kTables: state.kTables, last: state.last,
    customs: Object.values(state.customs).map((c) => ({ id: c.id, name: c.name, data: toB64(c.bytes) })),
  }, null, 1);
}

/** Проверяет файл копии; бросает Error с понятным текстом. Возвращает описание содержимого. */
export function parseBackup(text) {
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('Файл не похож на резервную копию PartCut: это не JSON'); }
  if (!j || j.app !== 'PartCut' || typeof j.version !== 'number') throw new Error('Файл не похож на резервную копию PartCut');
  if (j.version > BACKUP_VERSION) throw new Error('Копия сделана в более новой версии PartCut');
  return j;
}

export async function applyBackup(j) {
  state.settings = cleanSettings(j.settings);
  state.kTables = cleanK(j.kTables);
  state.last = j.last && typeof j.last === 'object' ? j.last : {};
  state.order = (Array.isArray(j.order) ? j.order : []).map(cleanItem).filter(Boolean);
  for (const id of Object.keys(state.customs)) await deleteCustom(id);
  for (const c of Array.isArray(j.customs) ? j.customs : []) {
    if (typeof c.id !== 'string' || typeof c.data !== 'string') continue;
    const rec = { id: c.id, name: String(c.name || 'Свой DXF'), bytes: fromB64(c.data) };
    state.customs[rec.id] = hydrate(rec);
    try { await tx('readwrite', (s) => s.put(rec)); } catch { /* ignore */ }
  }
  state.order = state.order.filter((i) => i.kind !== 'custom' || state.customs[i.customId]);
  write(K.settings, state.settings); write(K.k, state.kTables); write(K.last, state.last); write(K.order, state.order);
  emit();
}
