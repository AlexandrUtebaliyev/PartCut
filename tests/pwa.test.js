import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const listed = [...sw.matchAll(/'([^']+\.(?:js|css|html|webmanifest|woff2|png))'/g)].map((m) => m[1]);
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => `${d}/${e.name}`);

test('service worker кэширует все файлы приложения', () => {
  const need = [...walk('js'), ...walk('css'), ...walk('fonts').filter((f) => f.endsWith('.woff2')), ...walk('icons'),
    'vendor/jszip.min.js', 'index.html', 'manifest.webmanifest'];
  const missing = need.filter((f) => !listed.includes(f));
  assert.deepEqual(missing, []);
  for (const f of listed) assert.ok(fs.existsSync(path.join(root, f)), `${f} есть в списке, но нет на диске`);
});

test('манифест: название, иконки 192, 512 и maskable, относительные пути', () => {
  const m = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.name, 'PartCut — типовые детали');
  assert.equal(m.short_name, 'PartCut');
  assert.ok(m.icons.some((i) => i.sizes === '192x192'));
  assert.ok(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any'));
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const i of m.icons) { assert.ok(!i.src.startsWith('/')); assert.ok(fs.existsSync(path.join(root, i.src))); }
  assert.ok(!m.start_url.startsWith('/'));
});

test('index.html: название и относительные пути', () => {
  const h = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(h.includes('<title>PartCut — типовые детали</title>'));
  assert.ok(!/(?:src|href)="\//.test(h));
  assert.ok(!/https?:\/\//.test(h.replace('xmlns', '')));
});
