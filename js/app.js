// PartCut: экраны и навигация (hash-роутинг).
import {
  GALLERY, CATEGORIES, partById, defaultParams, isBend,
} from './parts.js';
import { evaluate, evalItem } from './checks.js';
import { DEFAULT_MATERIALS, findMaterial, GROUPS } from './materials.js';
import { defaultKTables, findKRow } from './bend.js';
import { thumbPath } from './dims.js';
import { buildZip, baseFileName, itemSizes, itemTitle } from './export.js';
import { parseDxf } from './dxf-read.js';
import {
  state, loadState, loadCustoms, subscribe, saveOrder, saveSettings, uid, saveCustom, renameCustom, deleteCustom,
  loadCustomBytes, exportBackup, parseBackup, applyBackup,
} from './store.js';
import {
  esc, fmt, fix, parseNum, plural, norm, ICON, ask, info, toast, download,
} from './ui.js';
import { renderPart } from './part-screen.js';
import { renderK } from './kfactor-screen.js';

export const APP_VERSION = '1.0.10';

const app = document.getElementById('app');
let cleanup = () => {};
let navCount = 0;
const galleryState = { cat: 'all', q: '' };

// ---------- маршруты ----------

function parseRoute() {
  const h = decodeURIComponent(location.hash || '#/').replace(/^#\/?/, '');
  const [name, a, b] = h.split('/');
  switch (name) {
    case 'part': return { name: 'part', id: a, uid: b };
    case 'order': return { name: 'order' };
    case 'kfactor': return { name: 'kfactor', group: a };
    case 'settings': return { name: 'settings' };
    case 'custom': return { name: 'custom', uid: a };
    default: return { name: 'gallery' };
  }
}

export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

function navHtml(active) {
  const n = state.order.length;
  const a = (id, href, icon, label) => `<a href="${href}"${active === id ? ' aria-current="page"' : ''}>${icon}${label}</a>`;
  return `<nav class="nav" aria-label="Основное меню">${a('gallery', '#/', ICON.gallery, 'Галерея')}${a('order', '#/order', ICON.order, `Заказ${n ? ' · ' + n : ''}`)}${a('kfactor', '#/kfactor', ICON.k, 'K-фактор')}</nav>`;
}

function shell(inner, active) {
  app.innerHTML = `<div id="updbar"></div><div class="screen">${inner}</div>${active ? navHtml(active) : ''}`;
  showUpdate();
  return app.querySelector('.screen');
}

function render() {
  cleanup();
  cleanup = () => {};
  const r = parseRoute();
  window.scrollTo(0, 0);
  try {
    if (r.name === 'gallery') cleanup = screenGallery();
    else if (r.name === 'order') cleanup = screenOrder();
    else if (r.name === 'settings') cleanup = screenSettings();
    else if (r.name === 'custom') cleanup = screenCustom(r);
    else if (r.name === 'kfactor') {
      const el = shell('', 'kfactor'); cleanup = renderK(el, r);
    } else if (r.name === 'part') {
      const el = shell('', null); cleanup = renderPart(el, r, go);
    }
  } catch (e) {
    console.error(e);
    app.innerHTML = '<div class="main"><p>Не удалось открыть экран. Вернитесь в галерею.</p><a class="btn" href="#/">В галерею</a></div>';
  }
}

window.addEventListener('hashchange', () => { navCount++; render(); });
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-back]');
  if (b && navCount > 0 && history.length > 1) { e.preventDefault(); history.back(); }
});

// ---------- миниатюры ----------

const thumbCache = new Map();
function shapeForThumb(part, p, res) {
  return part.section ? part.section(p, res.ctx).shape : res.shape;
}

function thumbOf(part) {
  if (!thumbCache.has(part.id)) {
    const p = defaultParams(part);
    const res = evaluate(part, p, { material: DEFAULT_MATERIALS[0], kTables: defaultKTables() });
    thumbCache.set(part.id, thumbPath(shapeForThumb(part, p, res)));
  }
  return thumbCache.get(part.id);
}

const svgThumb = (d, w = 120, h = 84) => `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}" fill="#D9E6F2" fill-rule="evenodd" stroke="#0B5CAD" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

// ---------- галерея ----------

function screenGallery() {
  const el = shell(`
    <div class="bar"><div class="bar-row"><div><h1>PartCut</h1><p class="sub">Типовые детали</p></div>
      <div style="display:flex;gap:6px;align-items:center"><button type="button" class="btn small" data-custom>Свой DXF</button>
      <a class="iconbtn" href="#/settings" aria-label="Настройки">${ICON.gear}</a></div></div>
      <label class="sr" for="q">Поиск детали</label>
      <input id="q" class="search" type="search" placeholder="Найти деталь" autocomplete="off" value="${esc(galleryState.q)}">
      <div class="chips" role="group" aria-label="Категория">${CATEGORIES.map((c) => `<button type="button" class="chip" data-cat="${c.id}" aria-pressed="${galleryState.cat === c.id}">${c.name}</button>`).join('')}</div></div>
    <div class="main"><div class="grid" data-grid></div><p class="empty" data-empty hidden>Ничего не найдено. Измените запрос или загрузите свой DXF.</p></div>`, 'gallery');
  const grid = el.querySelector('[data-grid]'), empty = el.querySelector('[data-empty]');
  const draw = () => {
    const q = norm(galleryState.q.trim());
    const list = GALLERY.filter((p) => (galleryState.cat === 'all' || p.category === galleryState.cat) && norm(p.name + ' ' + p.info).includes(q));
    grid.innerHTML = list.map((p) => `<a class="pcard" href="#/part/${p.id}">${svgThumb(thumbOf(p))}<b>${esc(p.name)}</b><span>${esc(p.info)}</span></a>`).join('');
    empty.hidden = list.length > 0;
  };
  draw();
  el.querySelector('#q').addEventListener('input', (e) => { galleryState.q = e.target.value; draw(); });
  el.querySelector('.chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    galleryState.cat = b.dataset.cat;
    el.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.cat === galleryState.cat)));
    draw();
  });
  el.querySelector('[data-custom]').addEventListener('click', () => go('#/custom'));
  return () => {};
}

// ---------- заказ ----------

const env = () => ({ materials: state.settings.materials, kTables: state.kTables, coef: state.settings.coef, customs: state.customs });

function orderThumb(item, res) {
  if (!res.shape) return '';
  try {
    if (item.kind === 'custom') return thumbPath(res.shape);
    const part = partById(item.partId);
    return thumbPath(shapeForThumb(part, item.params, res));
  } catch { return ''; }
}

function screenOrder() {
  const items = state.order;
  const evals = items.map((it) => evalItem(it, env()));
  const parts = items.reduce((s, it) => s + it.qty, 0);
  let mass = 0, cut = 0, pierce = 0;
  evals.forEach((r, i) => {
    if (!r.stats) return;
    mass += r.mass * items[i].qty; cut += r.stats.cut * items[i].qty / 1000; pierce += r.stats.pierces * items[i].qty;
  });
  const anyBad = evals.some((r) => r.hasError);
  const names = items.map((it) => baseFileName(it, state.customs));
  const sample = items.length ? names[0] + '.dxf' : 'Фланец_D200_S10_09Г2С_20шт.dxf';
  const el = shell(`
    <div class="bar"><h1>Заказ на раскрой</h1><p class="sub">${items.length} ${plural(items.length, 'позиция', 'позиции', 'позиций')}, ${parts} ${plural(parts, 'деталь', 'детали', 'деталей')}</p></div>
    <div class="main">${items.length ? `<div class="narrow" style="display:flex;flex-direction:column;gap:10px;width:100%">
      ${items.map((it, i) => cardHtml(it, evals[i], i)).join('')}
      <dl class="totals"><dt>Общая масса</dt><dd>${fix(mass, 1)} кг</dd><dt>Длина реза</dt><dd>${fix(cut, 1)} м</dd><dt>Врезки</dt><dd>${pierce}</dd></dl>
      <button type="button" class="btn danger" data-clear style="align-self:flex-start">Очистить заказ</button></div>`
    : `<div class="narrow" style="display:flex;flex-direction:column;gap:12px;align-items:flex-start"><p class="empty" style="text-align:left;margin:12px 0">Заказ пуст. Выберите деталь в галерее, задайте размеры и добавьте её в заказ.</p><a class="btn primary" href="#/">В галерею</a></div>`}</div>
    <div class="foot"><span class="hint">${items.length ? `В архиве ${items.length} ${plural(items.length, 'файл', 'файла', 'файлов')} DXF и спецификация. Пример имени: <span style="color:var(--text);overflow-wrap:anywhere">${esc(sample)}</span>` : 'После добавления деталей здесь появится кнопка скачивания ZIP.'}</span>
      ${anyBad ? '<div class="msg error" role="alert">В заказе есть позиции с ошибками. Исправьте их, чтобы скачать архив.</div>' : ''}
      <button type="button" class="btn primary" data-zip${items.length && !anyBad ? '' : ' disabled'}>Скачать ZIP с DXF</button></div>`, 'order');

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (b) {
      const i = Number(b.dataset.i), it = items[i], act = b.dataset.act;
      if (act === 'dup') {
        items.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(it)), uid: uid() });
        saveOrder(); render(); toast('Позиция продублирована');
      } else if (act === 'del') {
        items.splice(i, 1); saveOrder(); render();
        toast('Позиция удалена', 'Отменить', () => { items.splice(i, 0, it); saveOrder(); render(); });
      } else if (act === 'inc' || act === 'dec') {
        it.qty = Math.max(1, Math.min(999, it.qty + (act === 'inc' ? 1 : -1))); saveOrder(); render();
      } else if (act === 'recalc') {
        const row = findKRow(state.kTables, findMaterial(state.settings.materials, it.material).group, it.params.S);
        if (row) { it.fixed = { R: row.R, K: row.K, starter: !!row.starter }; saveOrder(); render(); toast('Позиция пересчитана по таблице K'); }
      }
      return;
    }
    if (e.target.closest('[data-clear]')) {
      if (await ask('Удалить все позиции из заказа?', 'Очистить')) { state.order.length = 0; saveOrder(); render(); }
      return;
    }
    const z = e.target.closest('[data-zip]');
    if (z && !z.disabled) {
      z.disabled = true; z.textContent = 'Собираю архив…';
      try {
        const out = await buildZip(items, { ...env(), bendsInDxf: state.settings.bendsInDxf, JSZip: window.JSZip, loadCustom: loadCustomBytes });
        download(out.blob, out.name);
        toast(`Скачан ${out.name}`);
      } catch (err) { await info(err.message || 'Не удалось собрать архив'); }
      z.disabled = false; z.textContent = 'Скачать ZIP с DXF';
    }
  });
  el.addEventListener('change', (e) => {
    const t = e.target.closest('[data-qty]');
    if (!t) return;
    const v = parseNum(t.value), i = Number(t.dataset.qty);
    if (Number.isInteger(v) && v >= 1 && v <= 999) { items[i].qty = v; saveOrder(); }
    render();
  });
  return () => {};
}

function cardHtml(it, res, i) {
  const title = itemTitle(it, state.customs);
  const S = it.kind === 'custom' ? it.S : it.params.S;
  const edit = it.kind === 'custom' ? `#/custom/${it.uid}` : `#/part/${it.partId}/${it.uid}`;
  const sizes = res.shape || it.kind === 'custom' ? (res.stats ? itemSizes(it, res) : '') : '';
  const err = res.messages.find((m) => m.level === 'error');
  const warn = res.messages.find((m) => m.level === 'warn');
  const total = res.mass * it.qty;
  const changed = res.tableChanged ? (() => {
    const row = findKRow(state.kTables, findMaterial(state.settings.materials, it.material).group, it.params.S);
    return `<div class="msg warn"><span>Таблица K изменилась. В позиции R ${fmt(it.fixed.R, 2)} мм, K ${fmt(it.fixed.K, 3)}${row ? `, сейчас R ${fmt(row.R, 2)} мм, K ${fmt(row.K, 3)}` : ', строки для этой толщины больше нет'}.</span>${row ? `<button type="button" class="linkbtn" data-act="recalc" data-i="${i}">Пересчитать</button>` : ''}</div>`;
  })() : '';
  return `<div class="ocard${res.hasError ? ' bad' : ''}">
    <div class="top">${svgThumb(orderThumb(it, res))}
      <div class="info"><b>${esc(title)}</b><span>${esc(sizes)}</span><span>${esc(it.material)}, ${fmt(S, 2)} мм</span></div>
      <div class="qty"><b>${it.qty} шт.</b><span>${res.hasError ? '—' : fix(total, 1) + ' кг'}</span></div></div>
    ${err ? `<div class="msg error">${esc(err.msg)}</div>` : warn && res.custom ? `<div class="msg warn">${esc(warn.msg)}</div>` : ''}${changed}
    <div class="acts"><a class="btn small" href="${edit}">Изменить</a>
      <span class="qrow"><button type="button" class="step" data-act="dec" data-i="${i}" aria-label="Количество меньше">−</button><input data-qty="${i}" inputmode="numeric" aria-label="Количество, шт." value="${it.qty}"><button type="button" class="step" data-act="inc" data-i="${i}" aria-label="Количество больше">+</button></span>
      <button type="button" class="btn small" data-act="dup" data-i="${i}">Дублировать</button>
      <button type="button" class="btn small danger" data-act="del" data-i="${i}">Удалить</button></div></div>`;
}

// ---------- настройки ----------

function screenSettings() {
  const s = state.settings;
  const coefs = [['web', 'Перемычка между контурами, × S'], ['hole', 'Отверстие или паз, × S'], ['flange', 'Крайняя полка, × S'], ['close', 'Близкие гибы, × S']];
  const el = shell(`
    <div class="bar back"><a class="iconbtn" href="#/" data-back aria-label="Назад в галерею">${ICON.back}</a><h1>Настройки</h1></div>
    <div class="main"><div class="narrow form" style="gap:14px">
      <section class="section"><h2>Материалы</h2><p>Плотность в г/см³. Группа определяет таблицу K-фактора для гибки.</p>
        <div class="form" data-mats></div><button type="button" class="btn small" data-addmat style="align-self:flex-start">+ Добавить материал</button></section>
      <section class="section"><h2>Пороги проверок</h2><p>Множитель умножается на толщину листа S. Меньше порога — предупреждение.</p>
        <div class="form">${coefs.map(([k, t]) => `<label class="lbl2">${t}<input class="fld" data-coef="${k}" inputmode="decimal" value="${fmt(s.coef[k], 3)}"></label>`).join('')}</div></section>
      <section class="section"><h2>DXF</h2>
        <label class="check"><input type="checkbox" data-bends${s.bendsInDxf ? ' checked' : ''}><span>Линии гиба в DXF<br><span class="hint">Слои BEND_UP и BEND_DOWN нельзя отправлять на рез. Перед раскроем отключите их в программе раскроя.</span></span></label></section>
      <section class="section"><h2>Резервная копия</h2><p>В файл попадают заказ, настройки, таблицы K-фактора и свои DXF. При загрузке данные на этом устройстве заменяются.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" data-export>Выгрузить копию</button>
        <label class="btn" style="cursor:pointer" for="bk">Загрузить копию</label><input id="bk" class="sr-only-file" type="file" accept=".json,application/json"></div></section>
      <p class="offline">PartCut ${APP_VERSION}. После первого открытия приложение работает без интернета.</p>
    </div></div>`, null);

  const mats = el.querySelector('[data-mats]');
  const drawMats = () => {
    mats.innerHTML = s.materials.map((m, i) => `<div class="mat" data-i="${i}">
      <input class="fld" data-m="name" aria-label="Название материала ${i + 1}" value="${esc(m.name)}">
      <input class="fld n" data-m="density" inputmode="decimal" aria-label="Плотность ${esc(m.name)}" value="${fmt(m.density, 3)}">
      <select class="fld" data-m="group" aria-label="Группа ${esc(m.name)}">${GROUPS.map((g) => `<option${g === m.group ? ' selected' : ''}>${g}</option>`).join('')}</select>
      <button type="button" class="iconbtn" data-delmat aria-label="Удалить ${esc(m.name)}">×</button></div>`).join('');
  };
  drawMats();
  mats.addEventListener('change', (e) => {
    const t = e.target, i = Number(t.closest('.mat').dataset.i), m = s.materials[i], f = t.dataset.m;
    if (f === 'name') {
      const v = t.value.trim();
      if (!v || s.materials.some((o, j) => j !== i && o.name === v)) { t.value = m.name; toast('Название пустое или уже есть в списке'); return; }
      state.order.forEach((it) => { if (it.material === m.name) it.material = v; });
      m.name = v; saveOrder();
    } else if (f === 'density') {
      const v = parseNum(t.value);
      if (!(v > 0 && v < 30)) { t.value = fmt(m.density, 3); toast('Плотность: число от 0 до 30 г/см³'); return; }
      m.density = v;
    } else m.group = t.value;
    saveSettings();
  });
  mats.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-delmat]');
    if (!b) return;
    const i = Number(b.closest('.mat').dataset.i), m = s.materials[i];
    if (s.materials.length < 2) { toast('Должен остаться хотя бы один материал'); return; }
    const used = state.order.filter((it) => it.material === m.name).length;
    if (used && !(await ask(`Материал «${m.name}» есть в заказе (${used} поз.). Удалить из списка? Позиции перейдут на первый материал списка.`, 'Удалить'))) return;
    s.materials.splice(i, 1);
    state.order.forEach((it) => { if (it.material === m.name) it.material = s.materials[0].name; });
    saveSettings(); saveOrder(); drawMats();
  });
  el.querySelector('[data-addmat]').addEventListener('click', () => {
    let n = 1;
    while (s.materials.some((m) => m.name === `Материал ${n}`)) n++;
    s.materials.push({ name: `Материал ${n}`, density: 7.85, group: 'Сталь' });
    saveSettings(); drawMats();
    const last = mats.lastElementChild.querySelector('input'); last.focus(); last.select();
  });
  el.querySelectorAll('[data-coef]').forEach((inp) => inp.addEventListener('change', () => {
    const v = parseNum(inp.value);
    if (!(v >= 0 && v <= 100)) { inp.value = fmt(s.coef[inp.dataset.coef], 3); toast('Множитель: число от 0 до 100'); return; }
    s.coef[inp.dataset.coef] = v; saveSettings();
  }));
  el.querySelector('[data-bends]').addEventListener('change', (e) => { s.bendsInDxf = e.target.checked; saveSettings(); });
  el.querySelector('[data-export]').addEventListener('click', () => {
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    download(new Blob([exportBackup()], { type: 'application/json' }), `PartCut_копия_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}.json`);
  });
  el.querySelector('#bk').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const j = parseBackup(await file.text());
      const n = Array.isArray(j.order) ? j.order.length : 0;
      if (!(await ask(`Заменить заказ (${n} поз.), настройки, таблицы K и свои DXF данными из файла? Текущие данные на этом устройстве будут потеряны.`, 'Заменить'))) return;
      await applyBackup(j);
      toast('Резервная копия загружена');
      go('#/order');
    } catch (err) { await info(err.message || 'Не удалось прочитать файл'); }
  });
  return () => {};
}

// ---------- свой DXF ----------

const MAX_DXF = 8 * 1024 * 1024;

function screenCustom(route) {
  const editing = route.uid ? state.order.find((i) => i.uid === route.uid && i.kind === 'custom') : null;
  let cur = editing ? { id: editing.customId, S: editing.S, material: editing.material, qty: editing.qty } : { id: null, S: 10, material: state.settings.materials[0].name, qty: 1 };
  const el = shell(`
    <div class="bar back"><a class="iconbtn" href="${editing ? '#/order' : '#/'}" data-back aria-label="Назад">${ICON.back}</a><h1>Свой DXF</h1></div>
    <div class="main"><div class="narrow form" style="gap:12px" data-body></div></div>`, null);
  const body = el.querySelector('[data-body]');

  function draw() {
    const rec = cur.id ? state.customs[cur.id] : null;
    const others = Object.values(state.customs).filter((c) => c.id !== cur.id);
    let html = `<div class="drop"><label class="btn primary" for="dxf" style="cursor:pointer">Выбрать файл DXF</label><input id="dxf" class="sr-only-file" type="file" accept=".dxf,.DXF"><p class="hint" style="margin-top:8px">Читаются LINE, ARC, CIRCLE, LWPOLYLINE и POLYLINE. Файл остаётся только на этом устройстве.</p></div>`;
    if (rec) {
      const pr = rec.parsed, tmp = { kind: 'custom', customId: rec.id, S: cur.S, material: cur.material, qty: cur.qty };
      const res = evalItem(tmp, env());
      const b = pr.bbox;
      html += `<div class="thumb">${res.shape ? svgThumb(thumbPath(res.shape, 300, 200, 10), 300, 200) : ''}</div>
        <p class="hint">Габарит ${fmt(b.x1 - b.x0, 2)} × ${fmt(b.y1 - b.y0, 2)} мм</p>
        ${pr.notes.map((n) => `<div class="msg ${pr.exact ? 'info' : 'warn'}">${esc(n)}</div>`).join('')}
        <div class="rows">
          <div class="row"><label class="lab" for="c-name">Название</label><input id="c-name" class="fld" style="max-width:60%;text-align:left" value="${esc(rec.name)}"></div>
          <div class="row"><label class="lab" for="c-s">Толщина S, мм</label><input id="c-s" class="fld" style="max-width:100px" inputmode="decimal" value="${fmt(cur.S, 3)}"></div>
          <div class="row"><label class="lab" for="c-mat">Материал</label><select id="c-mat">${state.settings.materials.map((m) => `<option${m.name === cur.material ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
          <div class="row"><label class="lab" for="c-q">Количество, шт.</label><input id="c-q" class="fld" style="max-width:100px" inputmode="numeric" value="${cur.qty}"></div></div>
        <div class="stats section" style="flex-direction:row"><span>Масса 1 шт.<b>${res.hasError ? '—' : (pr.exact ? '' : '≈ ') + fix(res.mass, 2) + ' кг'}</b></span><span>Длина реза<b>${pr.exact ? '' : '≈ '}${fix(pr.cut / 1000, 2)} м</b></span><span>Врезки<b>${pr.pierces}</b></span></div>
        ${pr.exact ? '' : '<div class="msg warn">Масса и длина реза приблизительные: проверьте контуры в исходном файле.</div>'}
        <div style="display:flex;gap:10px"><button type="button" class="btn" data-del style="flex:none">Удалить файл</button>
        <button type="button" class="btn primary" data-add style="flex:1"${res.hasError ? ' disabled' : ''}>${editing ? 'Сохранить' : 'В заказ'}: ${cur.qty} шт.</button></div>`;
    }
    if (others.length) {
      html += `<section class="section"><h2>Ранее загруженные</h2><div class="form">${others.map((c) => `<button type="button" class="btn" data-pick="${c.id}" style="justify-content:flex-start">${esc(c.name)}</button>`).join('')}</div></section>`;
    }
    body.innerHTML = html;
  }
  draw();

  body.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'dxf') {
      const file = t.files[0];
      t.value = '';
      if (!file) return;
      if (file.size > MAX_DXF) { await info('Файл больше 8 МБ. Упростите чертёж и загрузите снова.'); return; }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const name = file.name.replace(/\.dxf$/i, '') || 'Свой DXF';
      const id = await saveCustom(name, bytes);
      cur = { ...cur, id };
      draw();
    } else if (t.id === 'c-name') {
      const v = t.value.trim() || 'Свой DXF';
      await renameCustom(cur.id, v); draw();
    } else if (t.id === 'c-s') {
      const v = parseNum(t.value);
      if (v > 0 && v <= 200) cur.S = v; else toast('Толщина S: число от 0 до 200 мм');
      draw();
    } else if (t.id === 'c-mat') { cur.material = t.value; draw(); }
    else if (t.id === 'c-q') {
      const v = parseNum(t.value);
      if (Number.isInteger(v) && v >= 1 && v <= 999) cur.qty = v; else toast('Количество: целое число от 1 до 999');
      draw();
    }
  });
  body.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) { cur = { ...cur, id: pick.dataset.pick }; draw(); return; }
    if (e.target.closest('[data-del]')) {
      if (state.order.some((i) => i.kind === 'custom' && i.customId === cur.id && i !== editing)) { await info('Этот файл используется в заказе. Сначала удалите позицию.'); return; }
      if (await ask('Удалить загруженный файл с этого устройства?', 'Удалить')) {
        const id = cur.id; cur = { ...cur, id: null };
        if (editing) { go('#/order'); return; }
        await deleteCustom(id); draw();
      }
      return;
    }
    if (e.target.closest('[data-add]')) {
      const item = { uid: editing ? editing.uid : uid(), kind: 'custom', customId: cur.id, S: cur.S, material: cur.material, qty: cur.qty };
      if (editing) state.order[state.order.indexOf(editing)] = item; else state.order.push(item);
      saveOrder(); toast(editing ? 'Позиция сохранена' : 'Деталь добавлена в заказ'); go('#/order');
    }
  });
  return () => {};
}

// ---------- обновление приложения ----------

let waitingWorker = null;
function showUpdate() {
  const bar = document.getElementById('updbar');
  if (!bar || !waitingWorker) return;
  bar.innerHTML = '<div class="update" role="status"><span>Доступно обновление</span><button type="button">Обновить</button></div>';
  bar.querySelector('button').addEventListener('click', () => {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  });
}

function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !waitingWorker) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    const watch = (w) => w.addEventListener('statechange', () => {
      if (w.state === 'installed' && navigator.serviceWorker.controller) { waitingWorker = w; showUpdate(); }
    });
    if (reg.waiting && navigator.serviceWorker.controller) { waitingWorker = reg.waiting; showUpdate(); }
    reg.addEventListener('updatefound', () => reg.installing && watch(reg.installing));
    // установленное приложение может не перезагружаться днями: проверяем новую версию при возврате в него и раз в час
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 60 * 60 * 1000);
    check();
  }).catch((e) => console.warn('Service worker не зарегистрирован', e));
}

// ---------- запуск ----------

async function start() {
  loadState();
  await loadCustoms();
  subscribe(() => {
    const n = document.querySelector('.nav a[href="#/order"]');
    if (n) n.lastChild.textContent = `Заказ${state.order.length ? ' · ' + state.order.length : ''}`;
  });
  render();
  registerSW();
}

start();

export { DEFAULT_MATERIALS, isBend };
