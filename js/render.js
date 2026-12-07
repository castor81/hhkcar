import { h } from './util.js';
import { STATUS } from './config.js';
import { fmtDT, reqType, eqText, contactText } from './util.js';

export const statusBadge = (s) => h('span', { class: 'badge ' + s }, STATUS[s] || s);
export const roleBadge = (r) => h('span', { class: 'badge role-' + r }, { master: 'Master', dispatcher: 'Diszpécser', user: 'Felhasználó', requester: 'Igénylő' }[r] || r || '–');

export function detailRows(r) {
  return [
    ['Igényszám', r.req_no],
    ['Feladat kód', r.task_code],
    ['Feladat jellege', reqType(r)],
    ['Igénylő / kapcsolattartó', `${contactText(r)} · ${r.contact_email}`],
    ['Szervezeti elem', r.org_unit],
    ['Kiállás helye', r.pickup_place],
    ['Kiállás ideje', fmtDT(r.pickup_at)],
    ['Menetvonal', r.route],
    ['Igénybevétel kezdete', fmtDT(r.use_start)],
    ['Igénybevétel vége', fmtDT(r.use_end)],
    ['Szállítandó személyek száma', String(r.passengers ?? 0)],
    ['Igényelt gépjármű', `${r.vehicle_type} × ${r.vehicle_count}`],
    ['Eszközök', eqText(r)],
    ['Megjegyzés', r.note],
    ['Igénylő telefonszáma', r.phone],
  ].filter(([k, v]) => v || k === 'Megjegyzés' ? true : false).map(([k, v]) => [k, v || '–']);
}
export const kvTable = (rows) => h('table', { class: 'kv' }, h('tbody', null, rows.map(([k, v]) => h('tr', null, h('th', null, k), h('td', null, v)))));
