import { h, ic, debounce, dayKey, bp, monthLabel, monthRange, nowBp, HU_DOW, HU_MONTHS, dow, fmtDT, reqType, eqText, contactText } from '../util.js';
import { api, user } from '../api.js';
import { STATUS, TASK_TYPES, VEHICLES } from '../config.js';
import { toast, openSheet, confirmDialog } from '../ui.js';
import { COLS, napOf, tOf, exportXlsx, exportPdf } from '../export.js';
import { statusBadge, kvTable, detailRows } from '../render.js';

export function dispatchView(nav) {
  const now = nowBp();
  let Y = now.y, M = now.m, all = [], loading = true, loadErr = '';
  const F = { q: '', status: '', type: '', vehicle: '' };
  const root = h('div', { class: 'view' });
  const body = h('div');

  /* ---------- adatok ---------- */
  async function fetchMonth() { const { from, to } = monthRange(Y, M); return (await api(`/requests?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)).requests; }
  async function load() {
    loading = true; loadErr = ''; draw();
    try { all = await fetchMonth(); stamp(); }
    catch (e) { loadErr = e.message; all = []; }
    loading = false; draw();
  }
  /* csendes frissítés: az igénylő e-mailes válasza (megerősítés / törlés) magától megjelenik */
  const hhmm = () => new Date().toLocaleTimeString('hu-HU', { timeZone: 'Europe/Budapest', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const stamp = () => { if (syncEl) syncEl.textContent = 'Frissítve: ' + hhmm(); };
  let busy = false;
  async function refresh(manual) {
    if (busy || loading) return; busy = true;
    try {
      const fresh = await fetchMonth(); const before = new Map(all.map((r) => [r.id, r.status]));
      const changes = fresh.filter((r) => before.has(r.id) && before.get(r.id) !== r.status && r.responded_via === 'email');
      all = fresh; stamp(); draw();
      for (const r of changes) toast(r.status === 'confirmed' ? `${r.req_no}: az igénylő megerősítette az igényt.` : `${r.req_no}: az igénylő törlést kért – a törlésről Ön dönt.`, r.status === 'confirmed' ? 'ok' : 'warn', 10000);
      if (manual) toast('A lista frissítve.', 'ok', 1500);
    } catch (e) { if (manual) toast(e.message, 'err'); }
    busy = false;
  }
  let syncEl = null, delOpen = false;
  const timer = setInterval(() => { if (!root.isConnected) { clearInterval(timer); document.removeEventListener('visibilitychange', onVis); return; } if (!document.hidden) refresh(false); }, 20000);
  const onVis = () => { if (!document.hidden && root.isConnected) refresh(false); };
  document.addEventListener('visibilitychange', onVis);
  const patchLocal = (id, p) => { const r = all.find((x) => x.id === id); if (r) Object.assign(r, p); };

  /* ---------- műveletek ---------- */
  async function askConfirm(r, btn) {
    if (btn) btn.disabled = true;
    try {
      const res = await api(`/requests/${r.id}/request-confirmation`, { method: 'POST', body: {} });
      patchLocal(r.id, { status: 'confirm_pending', confirm_requested_at: new Date().toISOString() });
      if (res.ok) toast(`Megerősítő levél elküldve: ${r.contact_email}`);
      else { toast('A levelet nem sikerült kiküldeni (e-mail szolgáltatás). A hivatkozások kézzel továbbíthatók.', 'warn', 8000); if (res.links) showLinks(r, res.links); }
    } catch (e) { toast(e.message, 'err', 6000); }
    draw();
  }
  function showLinks(r, links) {
    let sh;
    const row = (t, u) => h('div', { class: 'field', style: { marginBottom: '10px' } }, h('label', null, t), h('div', { class: 'with-btn' }, h('input', { class: 'input', readonly: true, value: u, onclick: (e) => e.target.select() }), h('button', { class: 'iconbtn', type: 'button', onclick: () => { navigator.clipboard?.writeText(u); toast('Hivatkozás másolva.'); } }, ic('copy'))));
    sh = openSheet(h('div', null, h('h3', null, 'Megerősítő hivatkozások'), h('p', { class: 'hint' }, `${r.req_no} – az igénylő (${r.contact_email}) ezekkel válaszolhat.`), row('Igény megerősítése', links.confirm), row('Igény törlése', links.delete),
      h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => sh.close() }, 'Bezár'))), { cls: 'wide' });
  }
  async function del(r) {
    const reason = h('textarea', { class: 'input', placeholder: 'A törlés oka (nem kötelező)', rows: 2 });
    const ok = await confirmDialog({ title: 'Igény törlése', message: `${r.req_no} – ${contactText(r)}, ${fmtDT(r.use_start)}. Az igény a „Törölt igények” közé kerül, a napló megőrzi a törlés tényét.`, confirmText: 'Igen, törlöm', danger: true, extra: reason });
    if (!ok) return;
    try { await api(`/requests/${r.id}/delete`, { method: 'POST', body: { reason: reason.value } }); patchLocal(r.id, { status: 'deleted', deleted_at: new Date().toISOString(), deleted_by: user().name || user().login_id, deleted_reason: reason.value || null }); toast('Az igény törölve.'); draw(); }
    catch (e) { toast(e.message, 'err'); }
  }
  async function resend(r) { try { const x = await api(`/requests/${r.id}/copy`, { method: 'POST', body: {} }); x.ok ? toast('Összesítő elküldve.') : toast('A levél nem ment ki (e-mail szolgáltatás).', 'warn'); } catch (e) { toast(e.message, 'err'); } }

  function detail(r) {
    let sh;
    const code = h('input', { class: 'input', value: r.task_code || '', placeholder: 'pl. NKE HHK', maxlength: 80 });
    const hist = [['Rögzítve', fmtDT(r.created_at)], r.confirm_requested_at ? ['Megerősítés kérve', fmtDT(r.confirm_requested_at)] : null,
      r.responded_at ? [r.status === 'delete_requested' ? 'Az igénylő törlést kért' : 'Igénylői válasz', `${fmtDT(r.responded_at)} (e-mail)`] : null, r.status === 'deleted' ? ['Törölte', `${r.deleted_by || '–'} · ${fmtDT(r.deleted_at)}${r.deleted_reason ? ' · ' + r.deleted_reason : ''}`] : null].filter(Boolean);
    sh = openSheet(h('div', null,
      h('div', { class: 'row', style: { justifyContent: 'space-between', marginBottom: '8px' } }, h('h3', { style: { margin: 0 } }, 'Igény részletei'), statusBadge(r.status)),
      kvTable([...detailRows(r).filter(([k]) => k !== 'Feladat kód'), ...hist]),
      h('div', { class: 'field', style: { marginTop: '14px' } }, h('label', null, 'Feladat kód (diszpécser tölti ki)'), h('div', { class: 'with-btn' }, code,
        h('button', { class: 'btn', type: 'button', onclick: async () => { try { await api(`/requests/${r.id}`, { method: 'PATCH', body: { task_code: code.value } }); patchLocal(r.id, { task_code: code.value.trim() || null }); toast('Feladat kód mentve.'); draw(); } catch (e) { toast(e.message, 'err'); } } }, ic('check'), 'Mentés'))),
      h('div', { class: 'row end', style: { marginTop: '16px' } },
        r.status !== 'deleted' ? h('button', { class: 'btn danger', onclick: () => { sh.close(); del(r); } }, ic('trash'), 'Törlés') : null,
        h('button', { class: 'btn', onclick: () => resend(r) }, ic('mail'), 'Összesítő küldése'),
        r.status === 'delete_requested' ? h('p', { class: 'hint', style: { color: 'var(--danger)', flex: '1 1 100%' } }, 'Az igénylő e-mailben törlést kért. A törlésről a diszpécser dönt (Törlés gomb).') : null,
        r.status === 'submitted' || r.status === 'confirm_pending' ? h('button', { class: 'btn primary', onclick: () => { sh.close(); askConfirm(r); } }, ic('send'), r.status === 'submitted' ? 'Megerősítés kérése' : 'Megerősítés újrakérése') : null)), { cls: 'wide' });
  }

  /* ---------- havi felhívás (dupla megerősítés) ---------- */
  async function monthlyCall() {
    const opts = []; for (let i = 0; i < 6; i++) { let m = now.m + 1 + i, y = now.y; while (m > 12) { m -= 12; y++; } opts.push({ v: `${y}-${String(m).padStart(2, '0')}`, t: `${y}. ${HU_MONTHS[m - 1]}`, name: `${y}. ${HU_MONTHS[m - 1]}` }); }
    const sel = h('select', { class: 'input' }, opts.map((o) => h('option', { value: o.v }, o.t)));
    const text = h('p', { style: { padding: '12px 14px', borderRadius: '14px', background: 'var(--field)', border: '1px solid var(--edge2)', lineHeight: 1.6, margin: '12px 0' } });
    const paint = () => { const o = opts.find((x) => x.v === sel.value); text.textContent = `Kérem, hogy a ${o.name} havi gépjárműigényeket 3 munkanapon belül a HHKcar felületen rögzíteni szíveskedjenek.`; };
    sel.onchange = paint; paint();
    const step1 = await confirmDialog({ title: 'Felhívás havi gépjárműigények rögzítésére', message: 'A következő üzenet kerül kiküldésre a globális címlistára (minden regisztrált felhasználó):', confirmText: 'Tovább', extra: h('div', null, h('div', { class: 'field' }, h('label', null, 'Melyik hónapra vonatkozzon?'), sel), text) });
    if (!step1) return;
    let count = '?';
    try { count = (await api('/calls/recipients')).count; } catch { /* ignore */ }
    const o = opts.find((x) => x.v === sel.value);
    const step2 = await confirmDialog({ title: 'Biztosan kiküldi?', message: `A felhívás (${o.name} havi igények) ${count} címzettnek kerül kiküldésre. A művelet nem visszavonható.`, confirmText: 'Igen, kiküldöm', danger: true });
    if (!step2) return;
    try {
      const r = await api('/calls/monthly', { method: 'POST', body: { month: sel.value, confirm: true } });
      if (r.not_configured) toast('Az e-mail szolgáltatás nincs beállítva – a felhívás nem ment ki.', 'warn', 8000);
      else toast(`Felhívás kiküldve: ${r.sent}/${r.recipients} címzett${r.failed ? `, ${r.failed} sikertelen` : ''}.`, r.failed ? 'warn' : 'ok', 7000);
    } catch (e) { toast(e.message, 'err', 7000); }
  }

  /* ---------- megjelenítés ---------- */
  const matches = (r) => {
    if (F.status && r.status !== F.status) return false;
    if (F.type && r.task_type !== F.type) return false;
    if (F.vehicle && r.vehicle_type !== F.vehicle) return false;
    if (F.q) { const s = [r.req_no, r.task_code, reqType(r), contactText(r), r.contact_email, r.org_unit, r.pickup_place, r.route, r.vehicle_type, r.note, r.phone, eqText(r)].join(' ').toLowerCase(); if (!F.q.toLowerCase().split(/\s+/).every((w) => s.includes(w))) return false; }
    return true;
  };
  function cell(r, c, i) {
    const base = dayKey(r.use_start);
    const L = COLS[i]?.h;
    switch (i) {
      case 0: return h('td', { class: 'nap', 'data-l': L }, napOf(r));
      case 1: return h('td', { 'data-l': L }, r.task_code || h('span', { class: 'hint' }, '–'));
      case 2: return h('td', { 'data-l': L }, reqType(r));
      case 3: return h('td', { 'data-l': L }, contactText(r), h('span', { class: 'sub' }, r.contact_email));
      case 6: return h('td', { class: 'nowrap', 'data-l': L }, tOf(r.pickup_at, base));
      case 7: return h('td', { class: 'route', 'data-l': L }, r.route);
      case 8: case 9: return h('td', { class: 'nowrap', 'data-l': L }, tOf(r[i === 8 ? 'use_start' : 'use_end'], i === 8 ? base : dayKey(r.use_start)));
      case 11: return h('td', { 'data-l': L }, r.vehicle_type, eqText(r) ? h('span', { class: 'eq' }, eqText(r)) : null);
      case 15: return h('td', { 'data-l': L }, statusBadge(r.status), r.status === 'deleted' && r.deleted_by ? h('span', { class: 'sub' }, `${r.deleted_by}`) : null);
      default: return h('td', { 'data-l': L }, c.v(r));
    }
  }
  function table(rows, isDeleted = false) {
    if (!rows.length) return h('div', { class: 'empty' }, h('div', { class: 'big' }, isDeleted ? '🗂️' : '🚐'), isDeleted ? 'Nincs törölt igény ebben a hónapban.' : 'Nincs a szűrésnek megfelelő igény ebben a hónapban.');
    const tb = h('tbody');
    const groups = new Map(); for (const r of rows) { const k = dayKey(r.use_start); (groups.get(k) ?? groups.set(k, []).get(k)).push(r); }
    for (const [k, list] of groups) {
      const [y, m, d] = k.split('-').map(Number);
      tb.append(h('tr', { class: 'day' }, h('td', { colspan: COLS.length + 1 }, `${d}. – ${HU_DOW[dow(y, m, d)]}`, h('small', null, `${list.length} igény · ${list.reduce((a, r) => a + (r.passengers || 0), 0)} fő`))));
      for (const r of list) {
        const confirmBtn = r.status === 'submitted' || r.status === 'confirm_pending'
          ? h('button', { class: 'btn sm ' + (r.status === 'submitted' ? 'primary' : ''), type: 'button', title: 'E-mail küldése az igénylőnek megerősítő gombokkal', onclick: (e) => { e.stopPropagation(); askConfirm(r, e.currentTarget); } }, ic('send'), r.status === 'submitted' ? 'Megerősítés kérése' : 'Újrakérés') : null;
        const delBtn = r.status !== 'deleted' ? h('button', { class: 'btn sm danger', type: 'button', 'aria-label': 'Igény törlése', title: 'Igény törlése', onclick: (e) => { e.stopPropagation(); del(r); } }, ic('trash')) : null;
        tb.append(h('tr', { class: 'req st-' + r.status, onclick: () => detail(r) }, ...COLS.map((c, i) => cell(r, c, i)), h('td', { class: 'act' }, h('div', { class: 'row', style: { flexWrap: 'nowrap', justifyContent: 'flex-end' } }, confirmBtn, delBtn))));
      }
    }
    return h('div', { class: 'tablewrap glass' }, h('table', { class: 'grid' }, h('thead', null, h('tr', null, ...COLS.map((c) => h('th', null, c.h)), h('th', null, 'Műveletek'))), tb));
  }

  function draw() {
    const active = all.filter((r) => r.status !== 'deleted'), deleted = all.filter((r) => r.status === 'deleted');
    const shown = active.filter(matches), shownDel = deleted.filter(matches);
    const cnt = (s) => active.filter((r) => r.status === s).length;
    body.replaceChildren(
      h('div', { class: 'stats' },
        h('div', { class: 'stat glass' }, h('b', null, active.length), h('span', null, 'Aktív igény')),
        h('div', { class: 'stat glass' }, h('b', null, cnt('submitted')), h('span', null, 'Beküldött')),
        h('div', { class: 'stat glass' }, h('b', null, cnt('confirm_pending')), h('span', null, 'Megerősítésre vár')),
        h('div', { class: 'stat glass' }, h('b', null, cnt('confirmed')), h('span', null, 'Megerősített')),
        h('div', { class: 'stat glass' }, h('b', null, cnt('delete_requested')), h('span', null, 'Törlést kért')),
        h('div', { class: 'stat glass' }, h('b', null, active.reduce((a, r) => a + (r.passengers || 0), 0)), h('span', null, 'Szállítandó fő')),
        h('div', { class: 'stat glass' }, h('b', null, deleted.length), h('span', null, 'Törölt'))),
      loading ? h('div', { class: 'glass empty' }, 'Betöltés…') : loadErr ? h('div', { class: 'glass empty', style: { color: 'var(--danger)' } }, loadErr, h('div', null, h('button', { class: 'btn sm', onclick: load, style: { marginTop: '10px' } }, 'Újra')))
        : h('div', null, h('h2', { style: { margin: '4px 6px 10px', fontSize: '1.2rem' } }, monthLabel(Y, M)), table(shown),
          h('details', { class: 'deleted-sec glass', open: delOpen, ontoggle: (e) => { delOpen = e.currentTarget.open; } }, h('summary', null, ic('trash'), `Törölt igények (${deleted.length})`), shownDel.length || !deleted.length ? table(shownDel, true) : h('div', { class: 'empty' }, 'A szűrésnek nincs törölt találata.'))));
  }

  async function doExport(kind) {
    const active = all.filter((r) => r.status !== 'deleted'), deleted = all.filter((r) => r.status === 'deleted');
    if (!active.length && !deleted.length) return toast('Ebben a hónapban nincs exportálható igény.', 'warn');
    toast(kind === 'xlsx' ? 'Excel készítése…' : 'PDF készítése…', 'ok', 2000);
    try { kind === 'xlsx' ? await exportXlsx(Y, M, active, deleted) : await exportPdf(Y, M, active, deleted); toast('Az export elkészült.'); } catch (e) { toast('Az export nem sikerült: ' + e.message, 'err', 7000); }
  }
  const shift = (n) => { M += n; if (M < 1) { M = 12; Y--; } if (M > 12) { M = 1; Y++; } label.textContent = monthLabel(Y, M); load(); };
  const label = h('b', null, monthLabel(Y, M));
  const sel = (key, ph, opts) => { const s = h('select', { class: 'input', style: { width: 'auto', minWidth: '150px' }, 'aria-label': ph, onchange: (e) => { F[key] = e.target.value; draw(); } }, h('option', { value: '' }, ph), opts.map(([v, t]) => h('option', { value: v }, t))); return s; };

  root.append(
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Gépjárműigények'), h('p', null, 'Napi bontású igénylista – kattintson egy sorra a részletekhez.')),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => nav('#/new') }, ic('plus'), 'Igény felvétele'))),
    h('div', { class: 'toolbar glass' },
      h('div', { class: 'monthnav' }, h('button', { class: 'iconbtn', 'aria-label': 'Előző hónap', onclick: () => shift(-1) }, ic('chevL')), label, h('button', { class: 'iconbtn', 'aria-label': 'Következő hónap', onclick: () => shift(1) }, ic('chevR'))),
      h('input', { class: 'input search', placeholder: 'Keresés (név, útvonal, szervezet…)', 'aria-label': 'Keresés', oninput: debounce((e) => { F.q = e.target.value.trim(); draw(); }, 200) }),
      sel('status', 'Minden állapot', Object.entries(STATUS).filter(([k]) => k !== 'deleted')), sel('type', 'Minden feladat', TASK_TYPES.map((t) => [t, t])), sel('vehicle', 'Minden jármű', VEHICLES.map((v) => [v.id, v.id])),
      h('span', { class: 'grow' }),
      (syncEl = h('span', { class: 'hint nowrap' }, '')), h('button', { class: 'iconbtn', type: 'button', title: 'Lista frissítése', 'aria-label': 'Lista frissítése', onclick: () => refresh(true) }, ic('refresh')),
      h('button', { class: 'btn', onclick: () => doExport('xlsx') }, ic('download'), 'Excel'),
      h('button', { class: 'btn', onclick: () => doExport('pdf') }, ic('file'), 'PDF'),
      h('button', { class: 'btn primary', onclick: monthlyCall }, ic('bell'), 'Felhívás havi gépjárműigények rögzítésére')),
    body);
  load();
  return root;
}
