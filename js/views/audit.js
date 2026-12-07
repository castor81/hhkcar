import { h, ic, bp } from '../util.js';
import { api } from '../api.js';
import { roleBadge } from '../render.js';

const A = {
  login: 'Belépés', login_failed: 'Sikertelen belépés', password_changed: 'Jelszó módosítása', request_created: 'Igény véglegesítve', request_updated: 'Igény módosítva', request_deleted: 'Igény törölve',
  request_confirmed: 'Igény megerősítve', confirm_requested: 'Megerősítés kérve', copy_sent: 'Másolat elküldve', copy_failed: 'Másolat sikertelen', monthly_call: 'Havi felhívás',
  user_created: 'Felhasználó regisztrálva', user_updated: 'Felhasználó módosítva', user_activated: 'Fiók engedélyezve', user_deactivated: 'Fiók letiltva', pin_reset: 'Új PIN generálva',
  credentials_sent: 'Belépési adatok kiküldve', credentials_failed: 'Belépési adatok – sikertelen', export_xlsx: 'Excel export', export_pdf: 'PDF export',
};
const z = (n) => String(n).padStart(2, '0');
const stampS = (iso) => { const p = bp(iso); const s = new Date(iso).getUTCSeconds(); return `${p.y}. ${z(p.m)}. ${z(p.d)}. ${z(p.h)}:${z(p.mi)}:${z(s)}`; };

export function auditView() {
  const root = h('div', { class: 'view' });
  let rows = [], total = 0, asc = false, busy = false, done = false;
  const F = { q: '', action: '', from: '', to: '' };
  const list = h('div', { class: 'glass', style: { overflow: 'hidden' } });
  const count = h('span', { class: 'hint' });
  const more = h('button', { class: 'btn', style: { margin: '14px auto', display: 'flex' }, onclick: () => load(false) }, 'Továbbiak betöltése');

  async function load(reset = true) {
    if (busy) return; busy = true;
    if (reset) { rows = []; done = false; }
    const qs = new URLSearchParams({ limit: '200' });
    if (!reset && rows.length) qs.set('before', rows[rows.length - 1].id);
    if (F.q) qs.set('q', F.q); if (F.action) qs.set('action', F.action);
    if (F.from) qs.set('from', new Date(F.from + 'T00:00:00').toISOString());
    if (F.to) qs.set('to', new Date(new Date(F.to + 'T00:00:00').getTime() + 864e5).toISOString());
    try { const r = await api('/audit?' + qs); rows = rows.concat(r.entries); total = r.total; done = r.entries.length < 200; draw(); }
    catch (e) { list.replaceChildren(h('div', { class: 'empty', style: { color: 'var(--danger)' } }, e.message)); }
    busy = false;
  }
  function draw() {
    const shown = asc ? [...rows].reverse() : rows;
    count.textContent = `${rows.length} megjelenítve · összesen ${total} bejegyzés`;
    list.replaceChildren(...(shown.length ? shown.map((e) => h('div', { class: 'logrow' },
      h('time', null, stampS(e.ts)),
      h('div', null, h('div', { class: 'act' }, A[e.action] || e.action), h('div', { class: 'row', style: { gap: '6px', marginTop: '3px' } }, roleBadge(e.role))),
      h('div', null, h('div', null, e.summary), h('div', { class: 'meta' }, `${e.actor}${e.ip ? ' · ' + e.ip : ''}`)))) : [h('div', { class: 'empty' }, 'Nincs a szűrésnek megfelelő bejegyzés.')]),
    done ? null : more);
  }
  const reload = () => load(true);
  const sel = h('select', { class: 'input', style: { width: 'auto', minWidth: '190px' }, 'aria-label': 'Esemény típusa', onchange: (e) => { F.action = e.target.value; reload(); } }, h('option', { value: '' }, 'Minden esemény'), Object.entries(A).map(([k, v]) => h('option', { value: k }, v)));
  let t; const q = h('input', { class: 'input search', placeholder: 'Keresés a naplóban…', 'aria-label': 'Keresés', oninput: (e) => { clearTimeout(t); t = setTimeout(() => { F.q = e.target.value.trim(); reload(); }, 350); } });
  const dateIn = (k, lbl) => h('input', { class: 'input', type: 'date', 'aria-label': lbl, title: lbl, style: { width: 'auto' }, onchange: (e) => { F[k] = e.target.value; reload(); } });
  root.append(
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Napló'), h('p', null, 'Minden master, diszpécser és felhasználói tevékenység időrendben.'))),
    h('div', { class: 'lockline' }, ic('shield'), 'A napló csak bővíthető: a bejegyzések nem módosíthatók és nem törölhetők – a master számára sem (az adatbázis megakadályozza).'),
    h('div', { class: 'toolbar glass' }, q, sel, dateIn('from', 'Dátumtól'), dateIn('to', 'Dátumig'),
      h('button', { class: 'btn', onclick: () => { asc = !asc; draw(); } }, ic('clock'), 'Sorrend váltása'), h('span', { class: 'grow' }), count, h('button', { class: 'iconbtn', 'aria-label': 'Frissítés', onclick: reload }, ic('refresh'))),
    list);
  load();
  return root;
}
