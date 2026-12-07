import { h, ic, fmtDT, reqType, eqText } from '../util.js';
import { api } from '../api.js';
import { toast, openSheet } from '../ui.js';
import { statusBadge, kvTable, detailRows } from '../render.js';

export function myReqView(nav) {
  const root = h('div', { class: 'view' });
  const body = h('div', { class: 'cards' });
  const preset = (r) => ({ task_type: r.task_type, task_type_other: r.task_type_other || '', contact_name: r.contact_name, contact_rank: r.contact_rank || '', contact_email: r.contact_email, org_unit: r.org_unit, pickup_place: r.pickup_place, route: r.route || '', route_points: r.route_points || [], passengers: r.passengers, vehicle_type: r.vehicle_type, vehicle_count: r.vehicle_count, equipment: (r.equipment || []).map(({ name, qty }) => ({ name, qty })), note: r.note || '', phone: r.phone || '' });
  function card(r) {
    return h('article', { class: 'glass rcard' },
      h('div', { class: 'top' }, h('div', null, h('div', { class: 'no' }, r.req_no), h('div', { class: 'meta' }, reqType(r))), statusBadge(r.status)),
      h('div', null, h('b', null, fmtDT(r.use_start)), ' → ', fmtDT(r.use_end)),
      h('div', { class: 'meta' }, ic('route'), ' ', r.route),
      h('div', { class: 'meta' }, `${r.vehicle_type} × ${r.vehicle_count} · ${r.passengers} fő`, eqText(r) ? ` · ${eqText(r)}` : ''),
      r.status === 'deleted' ? h('div', { class: 'hint', style: { color: 'var(--danger)' } }, `Törölve: ${r.deleted_by || ''}${r.deleted_reason ? ' – ' + r.deleted_reason : ''}`) : null,
      h('div', { class: 'row', style: { marginTop: 'auto' } },
        h('button', { class: 'btn sm', onclick: () => { let sh; sh = openSheet(h('div', null, h('div', { class: 'row', style: { justifyContent: 'space-between', marginBottom: '8px' } }, h('h3', { style: { margin: 0 } }, 'Igény részletei'), statusBadge(r.status)), kvTable(detailRows(r)), h('div', { class: 'row end', style: { marginTop: '14px' } }, h('button', { class: 'btn', onclick: () => sh.close() }, 'Bezár'))), { cls: 'wide' }); } }, ic('info'), 'Részletek'),
        h('button', { class: 'btn sm', onclick: async (e) => { e.currentTarget.disabled = true; try { const x = await api(`/requests/${r.id}/copy`, { method: 'POST', body: {} }); x.ok ? toast('Az összesítőt elküldtük e-mailben.') : toast('A levél most nem ment ki.', 'warn'); } catch (er) { toast(er.message, 'err'); } e.currentTarget.disabled = false; } }, ic('mail'), 'Összesítő e-mailben'),
        h('button', { class: 'btn sm', onclick: () => { sessionStorage.setItem('hhkcar.preset', JSON.stringify(preset(r))); nav('#/new'); } }, ic('copy'), 'Új igény ebből')));
  }
  async function load() {
    body.replaceChildren(h('div', { class: 'glass empty', style: { gridColumn: '1/-1' } }, 'Betöltés…'));
    try {
      const { requests } = await api('/requests');
      body.replaceChildren(...(requests.length ? requests.map(card) : [h('div', { class: 'glass empty', style: { gridColumn: '1/-1' } }, h('div', { class: 'big' }, '🚐'), 'Még nem adott le igényt.', h('div', null, h('button', { class: 'btn primary', style: { marginTop: '12px' }, onclick: () => nav('#/new') }, ic('plus'), 'Új igény')))]));
    } catch (e) { body.replaceChildren(h('div', { class: 'glass empty', style: { gridColumn: '1/-1', color: 'var(--danger)' } }, e.message)); }
  }
  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Igényeim'), h('p', null, 'A korábban leadott igények és állapotuk.')), h('button', { class: 'btn primary', onclick: () => nav('#/new') }, ic('plus'), 'Új igény')), body);
  load();
  return root;
}
