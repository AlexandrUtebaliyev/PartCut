// Общие помощники интерфейса.

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Число с запятой, без лишних нулей. */
export function fmt(x, digits = 2) {
  if (!Number.isFinite(x)) return '—';
  return String(Math.round(x * 10 ** digits) / 10 ** digits).replace('.', ',');
}

/** Число с запятой и фиксированным числом знаков. */
export const fix = (x, d) => (Number.isFinite(x) ? x.toFixed(d).replace('.', ',') : '—');

/** Разбор ввода: принимает запятую и точку. Пустая строка и мусор дают NaN. */
export function parseNum(s) {
  const t = String(s).trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return NaN;
  return Number(t);
}

export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export const norm = (s) => String(s).toLowerCase().replace(/ё/g, 'е');

export const ICON = {
  back: '<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 4l-7 7 7 7"/></svg>',
  gear: '<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="11" cy="11" r="3"/><path d="M11 2.5v2.2M11 17.3v2.2M2.5 11h2.2M17.3 11h2.2M5 5l1.6 1.6M15.4 15.4L17 17M17 5l-1.6 1.6M6.6 15.4L5 17"/></svg>',
  gallery: '<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="6.5" height="6.5"/><rect x="12.5" y="3" width="6.5" height="6.5"/><rect x="3" y="12.5" width="6.5" height="6.5"/><circle cx="15.7" cy="15.7" r="3.3"/></svg>',
  order: '<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 3h12v16H5zM8 8h6M8 12h6"/></svg>',
  k: '<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 3v10a5 5 0 0 0 5 5h10M9 3v8a2 2 0 0 0 2 2h8"/></svg>',
};

/** Модальный вопрос: Promise<boolean>. */
export function ask(message, okLabel = 'Да', cancelLabel = 'Отмена') {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.innerHTML = `<p>${esc(message)}</p><div class="acts"><button class="btn" data-v="0">${esc(cancelLabel)}</button><button class="btn primary" data-v="1" style="min-height:44px">${esc(okLabel)}</button></div>`;
    document.body.appendChild(dlg);
    let done = false;
    const finish = (v) => { if (done) return; done = true; dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) finish(b.dataset.v === '1'); });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    dlg.querySelector('button.primary').focus();
  });
}

export function info(message) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.innerHTML = `<p>${esc(message)}</p><div class="acts"><button class="btn primary" style="min-height:44px">Понятно</button></div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => { if (e.target.closest('button')) { dlg.close(); dlg.remove(); resolve(); } });
    dlg.addEventListener('cancel', () => { dlg.remove(); resolve(); });
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  });
}

let toastTimer = null;
export function toast(message, action, onAction, ms = 4000) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  clearTimeout(toastTimer);
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  document.body.appendChild(el);
  if (action) el.querySelector('button').addEventListener('click', () => { el.remove(); onAction(); });
  toastTimer = setTimeout(() => el.remove(), ms);
}

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
