// Экран «K-фактор»: таблицы по группам материалов и подбор K по пробному гибу.
import { GROUPS } from './materials.js';
import {
  bendDeduction, kFromTrial, kValid, rValid, K_START, K_MAX,
} from './bend.js';
import { state, saveK } from './store.js';
import {
  esc, fmt, fix, parseNum, toast,
} from './ui.js';

const trial = { S: null, A: '50', B: '50', Lz: '94,7' };

export function renderK(root, route) {
  let gi = Math.max(0, Math.min(GROUPS.length - 1, Number(route.group) || 0));
  const group = () => GROUPS[gi];
  const rows = () => state.kTables[group()];

  root.innerHTML = `
    <div class="bar"><h1>K-фактор</h1><div class="chips" role="group" aria-label="Группа материалов"></div></div>
    <div class="main">
      <div class="narrow" style="display:flex;flex-direction:column;gap:12px">
        <table class="ktable"><thead><tr>
          <th scope="col" style="width:18%">S, мм</th><th scope="col" style="width:23%">R внутр., мм</th>
          <th scope="col" style="width:25%">K</th><th scope="col" style="width:22%">Вычет на 90°, мм</th><th scope="col" style="width:12%"><span class="sr">Удалить</span></th></tr></thead>
          <tbody></tbody></table>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button type="button" class="btn small" data-add>+ Добавить строку</button></div>
        <div class="hint" role="status" data-note></div>
        <section class="section"><h2>Подобрать K по пробному гибу</h2>
          <p>Согните полосу на 90° и измерьте полки снаружи. Радиус берётся из таблицы.</p>
          <div class="trial">
            <label>S, мм<select data-t="S"></select></label>
            <label>Полка A<input data-t="A" inputmode="decimal" autocomplete="off"></label>
            <label>Полка B<input data-t="B" inputmode="decimal" autocomplete="off"></label>
            <label>Заготовка<input data-t="Lz" inputmode="decimal" autocomplete="off"></label>
          </div>
          <button type="button" class="btn primary" data-apply></button>
          <div class="hint" data-why></div>
        </section>
      </div>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const tbody = $('tbody'), chips = $('.chips');

  chips.innerHTML = GROUPS.map((g, i) => `<button type="button" class="chip" aria-pressed="${i === gi}" data-g="${i}">${esc(g)}</button>`).join('');

  const rowValid = (r) => r.S > 0 && rValid(r.R) && kValid(r.K);
  const dupS = (r) => rows().some((o) => o !== r && Math.abs(o.S - r.S) < 1e-9);

  function drawTable() {
    tbody.innerHTML = rows().map((r, i) => `<tr data-i="${i}">
      <td><input data-f="S" inputmode="decimal" autocomplete="off" aria-label="Толщина строки ${i + 1}" value="${fmt(r.S, 3)}"></td>
      <td><input data-f="R" inputmode="decimal" autocomplete="off" aria-label="Радиус для ${fmt(r.S, 3)} мм" value="${fmt(r.R, 3)}"></td>
      <td><input class="k" data-f="K" inputmode="decimal" autocomplete="off" aria-label="K-фактор для ${fmt(r.S, 3)} мм" value="${fmt(r.K, 4)}">${r.starter ? '<span class="tag">стартовое</span>' : ''}</td>
      <td class="bd" data-bd></td>
      <td><button type="button" class="del" data-del aria-label="Удалить строку ${fmt(r.S, 3)} мм">×</button></td></tr>`).join('');
    tbody.querySelectorAll('tr').forEach((tr) => paintRow(tr));
    note(); fillTrial();
  }

  function paintRow(tr) {
    const r = rows()[Number(tr.dataset.i)];
    const ok = rowValid(r) && !dupS(r) && !tr.querySelector('[aria-invalid="true"]');
    tr.querySelector('[data-bd]').textContent = ok ? fix(bendDeduction(r.R, r.S, r.K), 2) : '—';
  }

  function note() {
    const el = $('[data-note]');
    const badInp = tbody.querySelector('[aria-invalid="true"]');
    const bad = badInp ? rows()[Number(badInp.closest('tr').dataset.i)] : rows().find((r) => !rowValid(r) || dupS(r));
    const starter = rows().some((r) => r.starter);
    el.classList.toggle('bad', !!bad);
    if (bad) el.textContent = dupS(bad) ? `Строка ${fmt(bad.S, 3)} мм повторяется: у каждой толщины одна строка.` : `Строка ${fmt(bad.S, 3)} мм: K должен быть от 0 до ${fmt(K_MAX)}, радиус не меньше 0.`;
    else if (starter) el.textContent = `${fmt(K_START)} — стартовое значение. Уточните его пробным гибом на своём инструменте.`;
    else el.textContent = 'Все значения K проверены пробным гибом.';
  }

  tbody.addEventListener('input', (e) => {
    const inp = e.target;
    const tr = inp.closest('tr');
    if (!tr) return;
    const r = rows()[Number(tr.dataset.i)], f = inp.dataset.f, v = parseNum(inp.value);
    const good = f === 'S' ? v > 0 : f === 'R' ? rValid(v) : kValid(v);
    inp.setAttribute('aria-invalid', good ? 'false' : 'true');
    if (good) {
      if (f === 'K' && Math.abs(v - r.K) > 1e-12) { r.starter = false; const tag = tr.querySelector('.tag'); if (tag) tag.remove(); }
      r[f] = v;
    }
    paintRow(tr); note();
    if (good && rowValid(r) && !dupS(r)) saveK();
    if (f === 'S') fillTrial();
  });
  tbody.addEventListener('change', () => {
    const before = rows().map((r) => r.S).join();
    const valid = rows().filter((r) => rowValid(r));
    if (valid.length === rows().length && !tbody.querySelector('[aria-invalid="true"]')) {
      rows().sort((a, b) => a.S - b.S);
      if (rows().map((r) => r.S).join() !== before) drawTable();
    }
  });
  tbody.addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    const i = Number(b.closest('tr').dataset.i), removed = rows().splice(i, 1)[0];
    saveK(); drawTable();
    toast(`Строка ${fmt(removed.S, 3)} мм удалена`, 'Отменить', () => { rows().splice(i, 0, removed); rows().sort((a, c) => a.S - c.S); saveK(); drawTable(); });
  });
  $('[data-add]').addEventListener('click', () => {
    const next = rows().length ? Math.floor(Math.max(...rows().map((r) => r.S))) + 1 : 2;
    rows().push({ S: next, R: next, K: K_START, starter: true });
    saveK(); drawTable();
    const last = tbody.lastElementChild;
    if (last) { last.scrollIntoView({ block: 'center' }); last.querySelector('input').focus(); last.querySelector('input').select(); }
  });
  chips.addEventListener('click', (e) => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    gi = Number(b.dataset.g);
    chips.querySelectorAll('.chip').forEach((c, i) => c.setAttribute('aria-pressed', String(i === gi)));
    trial.S = null;
    drawTable();
  });

  // ---- подбор K ----
  const tS = $('[data-t="S"]');
  function fillTrial() {
    const list = rows().filter((r) => rowValid(r) && !dupS(r));
    if (trial.S === null || !list.some((r) => r.S === trial.S)) trial.S = (list.find((r) => r.S === 3) || list[0] || { S: null }).S;
    tS.innerHTML = list.map((r) => `<option value="${r.S}"${r.S === trial.S ? ' selected' : ''}>${fmt(r.S, 3)}</option>`).join('');
    ['A', 'B', 'Lz'].forEach((k) => { const el = $(`[data-t="${k}"]`); if (document.activeElement !== el) el.value = trial[k]; });
    calc();
  }
  let calcRes = null;
  function calc() {
    const row = rows().find((r) => r.S === trial.S);
    const A = parseNum(trial.A), B = parseNum(trial.B), Lz = parseNum(trial.Lz);
    ['A', 'B', 'Lz'].forEach((k) => $(`[data-t="${k}"]`).setAttribute('aria-invalid', Number.isFinite(parseNum(trial[k])) && parseNum(trial[k]) > 0 ? 'false' : 'true'));
    const btn = $('[data-apply]'), why = $('[data-why]');
    calcRes = null;
    if (!row || !rowValid(row)) { btn.disabled = true; btn.textContent = 'Нет строки для этой толщины'; why.textContent = 'Добавьте строку в таблицу.'; why.className = 'hint bad'; return; }
    if (![A, B, Lz].every((x) => Number.isFinite(x) && x > 0)) { btn.disabled = true; btn.textContent = 'Введите размеры'; why.textContent = 'Полки A, B и длина заготовки должны быть числами больше нуля.'; why.className = 'hint bad'; return; }
    const { bd, K } = kFromTrial({ S: row.S, R: row.R, A, B, Lz });
    if (!kValid(K)) {
      btn.disabled = true; btn.textContent = `Проверьте размеры: K вне 0…${fmt(K_MAX)}`;
      why.textContent = `Получилось K = ${fix(K, 3)}, вычет ${fix(bd, 2)} мм. K должен быть больше 0 и не больше ${fmt(K_MAX)}. Проверьте полки и длину заготовки.`;
      why.className = 'hint bad'; return;
    }
    calcRes = { row, K: Math.round(K * 1000) / 1000 };
    btn.disabled = false; btn.textContent = `Записать K = ${fix(K, 3)} для ${fmt(row.S, 3)} мм`;
    why.textContent = `Вычет на гиб ${fix(bd, 2)} мм при R = ${fmt(row.R, 3)} мм.`; why.className = 'hint';
  }
  root.querySelector('.trial').addEventListener('input', (e) => {
    const k = e.target.dataset.t;
    if (k) { trial[k] = e.target.value; if (k === 'S') trial.S = Number(e.target.value); calc(); }
  });
  $('[data-apply]').addEventListener('click', () => {
    if (!calcRes) return;
    calcRes.row.K = calcRes.K; calcRes.row.starter = false;
    saveK(); drawTable();
    toast(`K = ${fix(calcRes.K, 3)} записан для ${fmt(calcRes.row.S, 3)} мм`);
  });

  drawTable();
  return () => {};
}
