// Экран детали: размеры, эскиз, проверки, DXF и добавление в заказ.
import { partById, defaultParams, isBend, f1 } from './parts.js';
import { evaluate } from './checks.js';
import { findMaterial } from './materials.js';
import { layoutSketch, sketchModel } from './dims.js';
import { writeDxf } from './dxf-write.js';
import { baseFileName } from './export.js';
import {
  state, saveOrder, rememberLast, getLast, uid,
} from './store.js';
import {
  esc, fmt, fix, parseNum, ICON, download, toast,
} from './ui.js';

const GROUPS_INDEX = { Сталь: 0, Нержавейка: 1, Алюминий: 2 };

function caption(part, p, res) {
  if (!res.shape || !res.shape.meta) return { main: '', note: '' };
  const m = res.shape.meta;
  let main = '';
  if (m.boxLines) {
    main = `Заготовка ${fmt(m.X, 1)} × ${fmt(m.Y, 1)} мм. Линии гиба на ${fmt(m.a, 1)} мм от каждого края, борта ${fmt(m.flapX, 1)} и ${fmt(m.flapY, 1)} мм`;
  } else {
    const word = (d) => (d === 'down' ? 'вниз' : 'вверх');
    main = `Wр = ${fmt(m.width, 1)} мм. Линии гиба на ${m.lines.map((l) => `${fmt(l.pos, 1)} (${word(l.dir)})`).join(', ')}`;
    if (part.id === 'hat') main += `. Полная ширина профиля B + 2·(A − S) = ${fmt(p.B + 2 * (p.A - p.S), 1)} мм`;
  }
  return { main, note: res.ctx.starter ? 'K не проверен пробным гибом' : '' };
}

export function renderPart(root, route, nav) {
  const part = partById(route.id);
  if (!part) { root.innerHTML = '<div class="main"><p>Такой детали нет.</p><a class="btn" href="#/">В галерею</a></div>'; return () => {}; }
  const editing = route.uid ? state.order.find((i) => i.uid === route.uid && i.kind === 'part') : null;
  const last = editing ? { params: { ...editing.params }, material: editing.material, qty: editing.qty } : getLast(part);
  const p = { ...defaultParams(part), ...(last ? last.params : {}) };
  let material = (last && state.settings.materials.some((m) => m.name === last.material)) ? last.material : state.settings.materials[0].name;
  let qty = last ? last.qty : 1;
  let focus = [];
  let lastGood = null;
  const bend = isBend(part);
  const back = editing ? '#/order' : '#/';

  root.innerHTML = `
    <div class="bar back"><a class="iconbtn" href="${back}" data-back aria-label="${editing ? 'Назад в заказ' : 'Назад в галерею'}">${ICON.back}</a><h1>${esc(part.name)}</h1></div>
    <div class="partbody">
      <div class="sketchbox"><div class="skwrap"></div><div class="caption" aria-live="polite"></div></div>
      <div class="main">
        <div class="msgs" role="status"></div>
        <div class="rows" data-rows></div>
      </div>
    </div>
    <div class="foot">
      <div class="stats"><span>Масса 1 шт.<b data-mass>—</b></span><span>Длина реза<b data-cut>—</b></span><span>Врезки<b data-pierce>—</b></span></div>
      <div class="acts"><button type="button" class="btn" data-dxf>DXF</button><button type="button" class="btn primary" data-add></button></div>
    </div>`;

  const $ = (sel) => root.querySelector(sel);
  const rowsEl = $('[data-rows]'), skwrap = $('.skwrap'), capEl = $('.caption'), msgsEl = $('.msgs'), sketchbox = $('.sketchbox');
  const inputs = {}, rowEls = {};

  const row = (q) => {
    if (q.type === 'enum') {
      return `<div class="row" data-row="${q.id}"><label class="lab" for="f-${q.id}">${esc(q.label)}</label>
        <select id="f-${q.id}" data-id="${q.id}">${q.options.map((o) => `<option value="${o.v}"${p[q.id] === o.v ? ' selected' : ''}>${esc(o.t)}</option>`).join('')}</select></div>`;
    }
    return `<div class="row" data-row="${q.id}"><label class="lab" for="f-${q.id}">${esc(q.label)}</label>
      <button type="button" class="step" data-step="-1" data-id="${q.id}" aria-label="${esc(q.label)}: меньше">−</button>
      <input id="f-${q.id}" class="val" data-id="${q.id}" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${fmt(p[q.id], 4)}">
      <button type="button" class="step" data-step="1" data-id="${q.id}" aria-label="${esc(q.label)}: больше">+</button></div>`;
  };
  const matOptions = () => state.settings.materials.map((m) => `<option${m.name === material ? ' selected' : ''}>${esc(m.name)}</option>`).join('');
  rowsEl.innerHTML = part.params.map(row).join('')
    + `<div class="row"><label class="lab" for="f-mat">Материал</label><select id="f-mat">${matOptions()}</select></div>`
    + `<div class="row"><label class="lab" for="f-qty">Количество, шт.</label>
        <button type="button" class="step" data-step="-1" data-id="qty" aria-label="Количество: меньше">−</button>
        <input id="f-qty" class="val" data-id="qty" inputmode="numeric" autocomplete="off" value="${qty}">
        <button type="button" class="step" data-step="1" data-id="qty" aria-label="Количество: больше">+</button></div>`
    + (bend ? '<div class="row" data-kinfo><span class="lab"></span><a class="linkbtn" href="#/kfactor">Настроить</a></div>' : '');
  rowsEl.querySelectorAll('[data-row]').forEach((el) => { rowEls[el.dataset.row] = el; });
  rowsEl.querySelectorAll('input[data-id]').forEach((el) => { inputs[el.dataset.id] = el; });

  const settingsOpts = () => ({ material: findMaterial(state.settings.materials, material), kTables: state.kTables, coef: state.settings.coef });
  let res = null;

  function skSize() {
    const wide = window.innerWidth >= 900;
    const width = Math.max(280, Math.floor(sketchbox.clientWidth - (wide ? 32 : 0)) || 340);
    const height = wide ? Math.max(340, Math.min(560, window.innerHeight - 260)) : 270;
    return { width, height };
  }

  function drawSketch() {
    const src = res.shape ? { p, res } : lastGood;
    if (!src) { skwrap.innerHTML = ''; return; }
    try {
      const model = sketchModel(part, src.p, src.res, focus);
      const { width, height } = skSize();
      skwrap.innerHTML = layoutSketch(model, { width, height, label: `Эскиз: ${part.name}` }).svg;
      skwrap.classList.toggle('stale', !res.shape);
    } catch (e) { skwrap.innerHTML = ''; console.error(e); }
  }

  function update() {
    res = evaluate(part, p, settingsOpts());
    if (res.shape) lastGood = { p: { ...p }, res };
    for (const q of part.params) {
      const inp = inputs[q.id];
      if (inp) inp.setAttribute('aria-invalid', res.messages.some((m) => m.field === q.id) ? 'true' : 'false');
    }
    const hidden = part.hidden ? part.hidden(p) : [];
    for (const q of part.params) if (rowEls[q.id]) rowEls[q.id].hidden = hidden.includes(q.id);
    drawSketch();

    const list = res.messages.filter((m) => m.level !== 'info');
    let html = '';
    if (!list.length && res.shape) {
      let ok = 'Проверка пройдена';
      if (bend) ok = `Развёртка ${fmt(res.shape.meta.width || res.shape.meta.X, 1)}${res.shape.meta.Y ? ` × ${fmt(res.shape.meta.Y, 1)}` : ''} мм, вычет на гиб ${fix(res.shape.meta.bd, 2)} мм`;
      else if (res.minWeb !== null && res.minWeb !== undefined) ok = `Проверка пройдена: перемычка ${fmt(res.minWeb, 1)} мм при толщине ${fmt(p.S, 2)} мм`;
      html = `<div class="msg ok">${esc(ok)}</div>`;
    }
    html += list.map((m) => `<div class="msg ${m.level}"><span>${esc(m.msg)}</span>${m.link ? `<a href="${m.link.href}">${esc(m.link.text)}</a>` : ''}</div>`).join('');
    msgsEl.innerHTML = html;

    const cap = res.shape ? caption(part, p, res) : { main: '', note: '' };
    capEl.innerHTML = cap.main ? `${esc(cap.main)}${cap.note ? `<small>${esc(cap.note)}</small>` : ''}` : '';

    const kinfo = $('[data-kinfo]');
    if (kinfo) {
      const c = res.ctx;
      kinfo.querySelector('.lab').innerHTML = c.missing || c.badRow ? 'K-фактор: нет строки для этой толщины'
        : `R = ${fmt(c.R, 2)} мм, K-фактор ${fmt(c.K, 3)}${c.starter ? ' (стартовое)' : ''}`;
      kinfo.querySelector('a').href = `#/kfactor/${GROUPS_INDEX[c.group] || 0}`;
    }
    const ok = res.shape && !res.hasError;
    $('[data-mass]').textContent = ok ? `${fix(res.mass, res.mass < 0.1 ? 3 : 2)} кг` : '—';
    $('[data-cut]').textContent = ok ? `${fix(res.stats.cut / 1000, 2)} м` : '—';
    $('[data-pierce]').textContent = ok ? String(res.stats.pierces) : '—';
    const add = $('[data-add]'), dxf = $('[data-dxf]');
    const qOk = Number.isInteger(qty) && qty >= 1 && qty <= 999;
    add.textContent = `${editing ? 'Сохранить' : 'В заказ'}: ${qOk ? qty : '—'} шт.`;
    const can = ok && qOk;
    add.disabled = !can; dxf.disabled = !ok;
  }

  const setVal = (id, v) => {
    if (id === 'qty') { qty = v; return; }
    p[id] = v;
  };

  rowsEl.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('input[data-id]')) {
      const v = parseNum(t.value);
      if (t.dataset.id === 'qty') {
        qty = v;
        t.setAttribute('aria-invalid', Number.isInteger(v) && v >= 1 && v <= 999 ? 'false' : 'true');
      } else setVal(t.dataset.id, v);
      update();
    }
  });
  rowsEl.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'f-mat') { material = t.value; update(); } else if (t.matches('select[data-id]')) { p[t.dataset.id] = t.value; update(); }
  });
  rowsEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-step]');
    if (!b) return;
    const id = b.dataset.id, dir = Number(b.dataset.step);
    let q, cur;
    if (id === 'qty') { q = { min: 1, max: 999, step: 1, def: 1 }; cur = qty; } else { q = part.params.find((x) => x.id === id); cur = p[id]; }
    if (!Number.isFinite(cur)) cur = q.def;
    let next = Math.round((cur + dir * q.step) * 1e6) / 1e6;
    next = Math.min(q.max, Math.max(q.min, next));
    setVal(id, next);
    inputs[id].value = fmt(next, 4);
    inputs[id].setAttribute('aria-invalid', 'false');
    update();
  });
  rowsEl.addEventListener('focusin', (e) => {
    if (!e.target.matches('input.val')) return;
    const t = e.target;
    setTimeout(() => { if (document.activeElement === t) t.select(); });
    if (t.dataset.id !== 'qty') { focus = [t.dataset.id]; drawSketch(); }
  });
  rowsEl.addEventListener('focusout', (e) => {
    const t = e.target;
    if (!t.matches('input.val')) return;
    const v = parseNum(t.value);
    if (Number.isFinite(v)) t.value = fmt(v, 4);
    if (t.dataset.id !== 'qty') { focus = []; drawSketch(); }
  });
  rowsEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input.val')) e.target.blur(); });

  // нажатие на букву на эскизе ставит фокус в поле
  const pick = (e) => {
    const g = e.target.closest('.dim');
    if (!g || !g.dataset.f) return;
    const ids = g.dataset.f.split(' ').filter((id) => inputs[id] && !(rowEls[id] && rowEls[id].hidden));
    if (!ids.length) return;
    e.preventDefault();
    inputs[ids[0]].focus();
    inputs[ids[0]].select();
  };
  skwrap.addEventListener('pointerdown', (e) => { if (e.target.closest('.dim')) e.preventDefault(); });
  skwrap.addEventListener('click', pick);

  $('[data-dxf]').addEventListener('click', () => {
    if (!res.shape || res.hasError) return;
    const item = { kind: 'part', partId: part.id, params: p, material, qty };
    const blob = new Blob([writeDxf(res.shape, { bends: state.settings.bendsInDxf })], { type: 'application/dxf' });
    download(blob, `${baseFileName(item, {})}.dxf`);
    rememberLast(part.id, { ...p }, material, qty);
  });

  $('[data-add]').addEventListener('click', () => {
    if (!res.shape || res.hasError) return;
    const fixed = bend ? { R: res.ctx.R, K: res.ctx.K, starter: res.ctx.starter } : undefined;
    const item = { uid: editing ? editing.uid : uid(), kind: 'part', partId: part.id, params: { ...p }, material, qty };
    if (fixed) item.fixed = fixed;
    if (editing) state.order[state.order.indexOf(editing)] = item; else state.order.push(item);
    rememberLast(part.id, { ...p }, material, qty);
    saveOrder();
    toast(editing ? 'Позиция сохранена' : 'Деталь добавлена в заказ');
    nav('#/order');
  });

  update();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (res) drawSketch(); }) : null;
  if (ro) ro.observe(sketchbox);
  window.addEventListener('resize', drawSketch);
  return () => { if (ro) ro.disconnect(); window.removeEventListener('resize', drawSketch); };
}

export { f1 };
