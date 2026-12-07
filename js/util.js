import { icon } from './icons.js';

/* ---- DOM ---- */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
}
export const ic = (n, cls) => { const s = document.createElement('span'); s.style.display = 'contents'; s.innerHTML = icon(n, cls); return s.firstChild; };
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/* ---- lazy scripts ---- */
const loaded = {};
export function loadScript(url) {
  return (loaded[url] ??= new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = url; s.onload = res; s.onerror = () => rej(new Error('Nem sikerült betölteni: ' + url)); document.head.append(s);
  }));
}
export function loadCss(url) {
  return (loaded[url] ??= new Promise((res) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = url; l.onload = res; document.head.append(l); }));
}

/* ---- Budapest idő ---- */
const TZ = 'Europe/Budapest';
const PF = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
export const HU_MONTHS = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
export const HU_DOW = ['vasárnap', 'hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat'];
export const HU_DOW_S = ['V', 'H', 'K', 'Sze', 'Cs', 'P', 'Szo'];
export function bp(iso) {
  const o = {};
  for (const p of PF.formatToParts(new Date(iso))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: (+o.hour) % 24, mi: +o.minute };
}
const bpOffset = (ts) => { ts = Math.floor(ts / 60000) * 60000; const p = bp(ts); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - ts; };
export function bpIso(y, m, d, h = 0, mi = 0) {
  const g = Date.UTC(y, m - 1, d, h, mi);
  let ts = g - bpOffset(g); ts = g - bpOffset(ts);
  return new Date(ts).toISOString();
}
export const dow = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const z = (n) => String(n).padStart(2, '0');
export const fmtTime = (iso) => { if (!iso) return '–'; const p = bp(iso); return `${z(p.h)}:${z(p.mi)}`; };
export const fmtDate = (iso) => { if (!iso) return '–'; const p = bp(iso); return `${p.y}. ${z(p.m)}. ${z(p.d)}.`; };
export const fmtDT = (iso) => { if (!iso) return '–'; const p = bp(iso); return `${p.y}. ${z(p.m)}. ${z(p.d)}. ${z(p.h)}:${z(p.mi)}`; };
export const dayKey = (iso) => { const p = bp(iso); return `${p.y}-${z(p.m)}-${z(p.d)}`; };
export const monthKey = (iso) => { const p = bp(iso); return `${p.y}-${z(p.m)}`; };
export const monthLabel = (y, m) => `${y}. ${HU_MONTHS[m - 1]} hó`;
export function monthRange(y, m) {
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return { from: bpIso(y, m, 1), to: bpIso(ny, nm, 1) };
}
export const nowBp = () => bp(new Date().toISOString());

/* ---- szöveg ---- */
export const reqType = (r) => (r.task_type === 'egyéb' && r.task_type_other ? `egyéb: ${r.task_type_other}` : r.task_type);
export const eqText = (r) => (r.equipment || []).map((e) => `${e.qty} db ${e.name.toLowerCase()}`).join(', ');
export const contactText = (r) => [r.contact_rank, r.contact_name].filter(Boolean).join(' ');
export const initials = (n) => (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join('').toUpperCase();
export function genPin() {
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
    const p = String(n).padStart(6, '0');
    if (!/^(\d)\1{5}$/.test(p) && !['123456', '654321', '012345', '123123', '121212'].includes(p)) return p;
  }
}
export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
export const stamp = () => { const p = nowBp(); return `${p.y}-${z(p.m)}-${z(p.d)}_${z(p.h)}${z(p.mi)}`; };
