import { h, ic, bp, bpIso, dow, HU_MONTHS, HU_DOW_S, fmtDT, nowBp } from './util.js';

/* ---------- téma ---------- */
export function initTheme() {
  let t = 'dark';
  try { t = localStorage.getItem('hhkcar.theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'); } catch { /* ignore */ }
  applyTheme(t);
}
export function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('hhkcar.theme', t); } catch { /* ignore */ }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'dark' ? '#0d0f18' : '#e9e4cf');
  window.dispatchEvent(new Event('hhkcar:theme'));
}
export const toggleTheme = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
export function themeButton() {
  const b = h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Sötét / világos téma váltása', title: 'Sötét / világos téma' });
  const paint = () => { b.replaceChildren(ic(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')); };
  b.onclick = () => { toggleTheme(); paint(); };
  paint();
  return b;
}

/* ---------- toast ---------- */
export function toast(msg, type = 'ok', ms = 4500) {
  let box = document.querySelector('.toasts');
  if (!box) { box = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
  const t = h('div', { class: 'toast glass ' + type }, ic(type === 'err' ? 'x' : type === 'warn' ? 'info' : 'check'), msg);
  box.append(t);
  setTimeout(() => { t.style.transition = '.3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, ms);
}

/* ---------- lap / modal ---------- */
export function openSheet(content, { cls = '', dismiss = true } = {}) {
  const prevFocus = document.activeElement;
  const scrim = h('div', { class: 'scrim', role: 'dialog', 'aria-modal': 'true' });
  const sheet = h('div', { class: 'sheet glass ' + cls }, content);
  scrim.append(sheet);
  let closed = false;
  const api = {
    el: sheet,
    close() { if (closed) return; closed = true; scrim.remove(); document.removeEventListener('keydown', onKey, true); document.body.style.overflow = ''; prevFocus?.focus?.(); api.onclose?.(); },
  };
  const onKey = (e) => { if (e.key === 'Escape' && dismiss) { e.stopPropagation(); api.close(); } };
  scrim.addEventListener('mousedown', (e) => { if (e.target === scrim && dismiss) api.close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(scrim);
  document.body.style.overflow = 'hidden';
  setTimeout(() => sheet.querySelector('[autofocus],button,input')?.focus?.(), 30);
  return api;
}
export function confirmDialog({ title, message, confirmText = 'Igen', cancelText = 'Mégsem', danger = false, extra = null }) {
  return new Promise((resolve) => {
    let sh;
    const done = (v) => { resolve(v); sh.close(); };
    const body = h('div', null,
      h('h3', null, title),
      h('p', { style: { margin: '0 0 14px', lineHeight: 1.55 } }, message),
      extra,
      h('div', { class: 'row end', style: { marginTop: '16px' } },
        h('button', { class: 'btn', type: 'button', onclick: () => done(false) }, cancelText),
        h('button', { class: 'btn ' + (danger ? 'danger solid' : 'primary'), type: 'button', autofocus: true, onclick: () => done(true) }, confirmText)));
    sh = openSheet(body, { dismiss: true });
    sh.onclose = () => resolve(false);
  });
}

/* ---------- görgethető számlap ---------- */
export function wheel({ min = 0, max = 99, step = 1, value = min, onChange, horizontal = false, pad2 = false, width }) {
  const items = [];
  for (let v = min; v <= max; v += step) items.push(v);
  const size = horizontal ? 62 : 44;
  const el = h('div', { class: 'wheel' + (horizontal ? ' h' : ''), tabindex: 0, role: 'listbox', 'aria-label': 'Görgethető számlap' });
  if (width) el.style.width = width;
  const els = items.map((v, i) => h('div', { class: 'it', role: 'option', onclick: () => el.scrollTo({ [horizontal ? 'left' : 'top']: i * size, behavior: 'smooth' }) }, pad2 ? String(v).padStart(2, '0') : String(v)));
  el.append(h('div', { class: 'pad' }), ...els, h('div', { class: 'pad' }));
  const box = h('div', { class: 'wheelbox' + (horizontal ? ' h' : '') }, el);
  let cur = value, timer;
  const idxOf = (v) => Math.max(0, Math.min(items.length - 1, Math.round((v - min) / step)));
  const mark = (i) => els.forEach((e, k) => e.classList.toggle('sel', k === i));
  const toValue = () => { const i = idxOf(min + 0); void i; };
  void toValue;
  const jump = (v, smooth = false) => { const i = idxOf(v); mark(i); el.scrollTo({ [horizontal ? 'left' : 'top']: i * size, behavior: smooth ? 'smooth' : 'auto' }); };
  const onScroll = () => {
    const i = Math.max(0, Math.min(items.length - 1, Math.round((horizontal ? el.scrollLeft : el.scrollTop) / size)));
    mark(i);
    clearTimeout(timer);
    timer = setTimeout(() => { const nv = items[i]; if (nv !== cur) { cur = nv; onChange?.(nv); } }, 90);
  };
  el.addEventListener('scroll', onScroll, { passive: true });
  el.addEventListener('keydown', (e) => {
    const k = horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    if (e.key === k[0] || e.key === k[1]) { e.preventDefault(); const i = idxOf(cur) + (e.key === k[1] ? 1 : -1); if (i >= 0 && i < items.length) { jump(items[i], true); } }
  });
  new ResizeObserver(() => jump(cur)).observe(el);
  mark(idxOf(cur));
  requestAnimationFrame(() => jump(cur));
  box.get = () => cur;
  box.set = (v) => { cur = v; jump(v); };
  return box;
}

/* ---------- dátum + idő mező ---------- */
export function dtField({ label, value = '', required = false, onChange, placeholder = 'Dátum és idő kiválasztása' }) {
  let iso = value;
  const input = h('input', { class: 'input', readonly: true, placeholder, 'aria-label': label, inputmode: 'none' });
  const wrap = h('div', { class: 'dtfield' }, input, ic('calendar'));
  const paint = () => { input.value = iso ? fmtDT(iso) : ''; };
  paint();
  const open = () => {
    const base = iso ? bp(iso) : (() => { const n = nowBp(); return { ...n, h: 8, mi: 0 }; })();
    const st = { y: base.y, m: base.m, d: base.d, h: base.h, mi: Math.round(base.mi / 5) * 5 % 60, vy: base.y, vm: base.m };
    const grid = h('div', { class: 'cal-grid' });
    const title = h('b');
    const hw = wheel({ min: 0, max: 23, value: st.h, pad2: true, width: '84px', onChange: (v) => (st.h = v) });
    const mw = wheel({ min: 0, max: 55, step: 5, value: st.mi, pad2: true, width: '84px', onChange: (v) => (st.mi = v) });
    const draw = () => {
      title.textContent = `${st.vy}. ${HU_MONTHS[st.vm - 1]}`;
      grid.replaceChildren(...['H', 'K', 'Sze', 'Cs', 'P', 'Szo', 'V'].map((d) => h('div', { class: 'dow' }, d)));
      const first = (dow(st.vy, st.vm, 1) + 6) % 7;
      const dim = new Date(Date.UTC(st.vy, st.vm, 0)).getUTCDate();
      const prevDim = new Date(Date.UTC(st.vy, st.vm - 1, 0)).getUTCDate();
      const today = nowBp();
      for (let i = 0; i < 42; i++) {
        let y = st.vy, m = st.vm, d = i - first + 1, mut = false;
        if (d < 1) { m--; if (m < 1) { m = 12; y--; } d = prevDim + d; mut = true; }
        else if (d > dim) { m++; if (m > 12) { m = 1; y++; } d -= dim; mut = true; }
        grid.append(h('button', {
          type: 'button',
          class: (mut ? 'mut ' : '') + (y === today.y && m === today.m && d === today.d ? 'today ' : '') + (y === st.y && m === st.m && d === st.d ? 'sel' : ''),
          onclick: () => { st.y = y; st.m = m; st.d = d; st.vy = y; st.vm = m; draw(); },
        }, String(d)));
      }
    };
    const shift = (n) => { st.vm += n; if (st.vm < 1) { st.vm = 12; st.vy--; } if (st.vm > 12) { st.vm = 1; st.vy++; } draw(); };
    draw();
    let sh;
    const body = h('div', null,
      h('h3', null, label),
      h('div', { class: 'cal-head' },
        h('button', { class: 'iconbtn', type: 'button', onclick: () => shift(-1), 'aria-label': 'Előző hónap' }, ic('chevL')), title,
        h('button', { class: 'iconbtn', type: 'button', onclick: () => shift(1), 'aria-label': 'Következő hónap' }, ic('chevR'))),
      grid,
      h('div', { class: 'timepick' }, hw, h('span', { class: 'colon' }, ':'), mw),
      h('div', { class: 'hint', style: { textAlign: 'center' } }, 'óra : perc (budapesti idő)'),
      h('div', { class: 'row', style: { marginTop: '14px', justifyContent: 'space-between' } },
        h('div', { class: 'row' },
          h('button', { class: 'btn sm', type: 'button', onclick: () => { const n = nowBp(); st.y = st.vy = n.y; st.m = st.vm = n.m; st.d = n.d; draw(); } }, 'Ma'),
          iso ? h('button', { class: 'btn sm danger', type: 'button', onclick: () => { iso = ''; paint(); onChange?.(''); sh.close(); } }, 'Törlés') : null),
        h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', onclick: () => sh.close() }, 'Mégsem'),
          h('button', { class: 'btn primary', type: 'button', onclick: () => { iso = bpIso(st.y, st.m, st.d, hw.get(), mw.get()); paint(); input.classList.remove('bad'); onChange?.(iso); sh.close(); } }, 'Kész'))));
    sh = openSheet(body);
  };
  input.addEventListener('click', open);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  return {
    el: h('div', { class: 'field' }, h('label', null, label, required ? h('span', { class: 'req' }, ' *') : null), wrap),
    input,
    get: () => iso,
    set: (v) => { iso = v; paint(); },
    bad: (b = true) => input.classList.toggle('bad', b),
  };
}
