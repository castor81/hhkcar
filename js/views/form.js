import { h, ic, debounce, bp, fmtDT } from '../util.js';
import { api, user } from '../api.js';
import { TASK_TYPES, VEHICLES, EQUIPMENT, RANKS } from '../config.js';
import { dtField, wheel, toast, openSheet, confirmDialog } from '../ui.js';
import { pickPlace, pickRoute } from '../map.js';
import { kvTable } from '../render.js';

const draftKey = () => `hhkcar.draft.${user()?.id}`;
const phoneKey = 'hhkcar.phone';

function blank() {
  const u = user() || {};
  let phone = u.phone || '';
  try { phone = localStorage.getItem(phoneKey) || phone; } catch { /* ignore */ }
  return { task_type: '', task_type_other: '', contact_name: u.name && u.role === 'user' ? u.name : '', contact_rank: u.rank || '', contact_email: u.email || '', org_unit: u.org_unit || '',
    pickup_place: '', pickup_at: '', route: '', route_points: [], use_start: '', use_end: '', passengers: 0, vehicle_type: '', vehicle_count: 1, equipment: [], note: '', phone };
}

export function formView(nav, preset) {
  let S = blank();
  let rememberPhone = false;
  try { rememberPhone = !!localStorage.getItem(phoneKey); } catch { /* ignore */ }
  if (preset) S = { ...S, ...preset };
  else { try { const d = JSON.parse(localStorage.getItem(draftKey()) || 'null'); if (d) S = { ...S, ...d }; } catch { /* ignore */ } }
  const saveDraft = debounce(() => { try { localStorage.setItem(draftKey(), JSON.stringify(S)); } catch { /* ignore */ } }, 400);
  const touch = () => saveDraft();
  const errs = {}; // mező → element
  const root = h('div', { class: 'view' });

  /* --- segédek --- */
  const fld = (label, control, req = true, key) => { const f = h('div', { class: 'field' }, h('label', null, label, req ? h('span', { class: 'req' }, ' *') : null), control); if (key) errs[key] = control; return f; };
  const text = (key, ph = '', attrs = {}) => { const i = h('input', { class: 'input', value: S[key], placeholder: ph, ...attrs, oninput: (e) => { S[key] = e.target.value; e.target.classList.remove('bad'); touch(); } }); errs[key] = i; return i; };
  const area = (key, ph = '', rows = 3) => { const i = h('textarea', { class: 'input', rows, placeholder: ph, oninput: (e) => { S[key] = e.target.value; e.target.classList.remove('bad'); touch(); } }); i.value = S[key]; errs[key] = i; return i; };
  const sec = (n, title, ...kids) => h('section', { class: 'sec glass' }, h('h2', null, h('span', { class: 'n' }, n), title), ...kids);

  /* 1 – feladat jellege */
  const otherIn = text('task_type_other', 'Írja le a feladat jellegét…');
  const otherField = h('div', { class: 'field', style: { marginTop: '12px' }, hidden: S.task_type !== 'egyéb' }, h('label', null, 'Egyéb feladat jellege', h('span', { class: 'req' }, ' *')), otherIn);
  const typePills = h('div', { class: 'pills', id: 'f-task_type' });
  errs.task_type = typePills;
  const drawTypes = () => typePills.replaceChildren(...TASK_TYPES.map((t) => h('button', { type: 'button', class: 'pill' + (S.task_type === t ? ' on' : ''), onclick: () => { S.task_type = t; otherField.hidden = t !== 'egyéb'; typePills.classList.remove('bad'); drawTypes(); touch(); if (t === 'egyéb') otherIn.focus(); } }, t.charAt(0).toUpperCase() + t.slice(1))));
  drawTypes();

  /* 4 – kiállás helye */
  const placeIn = text('pickup_place', 'pl. ZMLEC, NKE Főépület…');
  const placeMap = h('button', { class: 'iconbtn', type: 'button', title: 'Hely kiválasztása a térképen', 'aria-label': 'Hely kiválasztása a térképen', onclick: async () => {
    const r = await pickPlace('Kiállás helye a térképen').catch((e) => { toast(e.message, 'err'); return null; });
    if (r) { S.pickup_place = r.name; placeIn.value = r.name; placeIn.classList.remove('bad'); touch(); }
  } }, ic('globe'));

  /* 5, 7, 8 – időpontok */
  const pickup = dtField({ label: 'Kiállás ideje', required: true, value: S.pickup_at, onChange: (v) => { S.pickup_at = v; pickup.bad(false); if (v && !S.use_start) { S.use_start = v; start.set(v); } touch(); } });
  const start = dtField({ label: 'Igénybevétel kezdete', required: true, value: S.use_start, onChange: (v) => { S.use_start = v; start.bad(false); touch(); } });
  const end = dtField({ label: 'Igénybevétel vége', required: true, value: S.use_end, onChange: (v) => { S.use_end = v; end.bad(false); touch(); } });

  /* 6 – menetvonal */
  const routeIn = area('route', 'pl. ZMLEC – Tata – ZMLEC', 3);
  const routeMap = h('button', { class: 'iconbtn', type: 'button', title: 'Menetvonal kijelölése a térképen', 'aria-label': 'Menetvonal kijelölése a térképen', onclick: async () => {
    const r = await pickRoute(S.route_points).catch((e) => { toast(e.message, 'err'); return null; });
    if (r) { S.route = r.text; S.route_points = r.points; routeIn.value = r.text; routeIn.classList.remove('bad'); touch(); }
  } }, ic('globe'));

  /* 9 – létszám */
  const paxLabel = h('b', { style: { fontSize: '1.6rem', fontFamily: 'var(--font-head)' } }, String(S.passengers));
  const pax = wheel({ min: 0, max: 100, value: S.passengers, onChange: (v) => { S.passengers = v; paxLabel.textContent = v; touch(); } });

  /* 10 – gépjármű */
  const vehBox = h('div', { class: 'pills' });
  errs.vehicle_type = vehBox;
  const cntEl = h('span', null, String(S.vehicle_count));
  const stepper = h('div', { class: 'stepper' },
    h('button', { type: 'button', 'aria-label': 'Kevesebb', onclick: () => { S.vehicle_count = Math.max(1, S.vehicle_count - 1); cntEl.textContent = S.vehicle_count; touch(); } }, '−'), cntEl,
    h('button', { type: 'button', 'aria-label': 'Több', onclick: () => { S.vehicle_count = Math.min(50, S.vehicle_count + 1); cntEl.textContent = S.vehicle_count; touch(); } }, '+'));
  const drawVeh = () => vehBox.replaceChildren(...VEHICLES.map((v) => h('button', { type: 'button', class: 'pill' + (S.vehicle_type === v.id ? ' on' : ''), onclick: () => { S.vehicle_type = v.id; vehBox.classList.remove('bad'); drawVeh(); touch(); } }, h('span', { class: 'em' }, v.em), v.id)));
  drawVeh();

  /* 11 – eszközök */
  const eqPills = h('div', { class: 'pills' });
  const eqList = h('div');
  const drawEq = () => {
    eqPills.replaceChildren(...EQUIPMENT.map((n) => {
      const on = n === 'Egyéb' ? false : S.equipment.some((e) => e.name === n);
      return h('button', { type: 'button', class: 'pill' + (on ? ' on' : ''), onclick: () => {
        if (n === 'Egyéb') S.equipment.push({ name: '', qty: 1, custom: true });
        else if (on) S.equipment = S.equipment.filter((e) => e.name !== n); else S.equipment.push({ name: n, qty: 1 });
        drawEq(); touch();
      } }, n === 'Egyéb' ? '+ Egyéb eszköz' : n);
    }));
    eqList.replaceChildren(...S.equipment.map((e) => {
      const q = h('span', { class: 'qtyv' }, `${e.qty} db`);
      const w = wheel({ min: 1, max: 200, value: e.qty, horizontal: true, onChange: (v) => { e.qty = v; q.textContent = `${v} db`; touch(); } });
      const nm = e.custom ? h('input', { class: 'input', style: { maxWidth: '200px' }, placeholder: 'Eszköz megnevezése', value: e.name, oninput: (ev) => { e.name = ev.target.value; touch(); } }) : h('span', { class: 'nm' }, e.name);
      return h('div', { class: 'eqrow' }, nm, h('div', { style: { flex: 1, minWidth: '220px' } }, w), q,
        h('button', { class: 'iconbtn', type: 'button', style: { width: '36px', height: '36px' }, 'aria-label': 'Eszköz eltávolítása', onclick: () => { S.equipment = S.equipment.filter((x) => x !== e); drawEq(); touch(); } }, ic('x')));
    }));
  };
  drawEq();

  /* 12, 13 */
  const noteIn = area('note', 'Egyéb közlendő, a feladat rövid leírása…', 3);
  const phoneIn = text('phone', '+36 30 123 4567', { type: 'tel', inputmode: 'tel', autocomplete: 'tel' });
  const remember = h('input', { type: 'checkbox', checked: rememberPhone });

  /* --- ürítés --- */
  const reset = async () => {
    if (!(await confirmDialog({ title: 'Űrlap ürítése', message: 'Biztosan törli az eddig kitöltött adatokat?', confirmText: 'Igen, ürítse', danger: true }))) return;
    try { localStorage.removeItem(draftKey()); } catch { /* ignore */ }
    nav('#/new?fresh=' + Date.now());
  };

  /* --- validálás --- */
  function validate() {
    const bad = (key, el, msg) => { el?.classList?.add('bad'); (el?.input || el)?.classList?.add('bad'); el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); toast(msg, 'err'); return false; };
    if (!S.task_type) return bad('task_type', typePills, 'Válassza ki a feladat jellegét.');
    if (S.task_type === 'egyéb' && !S.task_type_other.trim()) return bad('', otherIn, 'Egyéb feladat esetén adja meg a feladat jellegét.');
    if (!S.contact_name.trim()) return bad('', errs.contact_name, 'Adja meg az igénylő nevét.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(S.contact_email.trim())) return bad('', errs.contact_email, 'Adjon meg érvényes e-mail címet.');
    if (!S.org_unit.trim()) return bad('', errs.org_unit, 'Adja meg a szervezeti elemet.');
    if (!S.pickup_place.trim()) return bad('', placeIn, 'Adja meg a kiállás helyét.');
    if (!S.pickup_at) return bad('', pickup.input, 'Adja meg a kiállás idejét.');
    if (!S.route.trim()) return bad('', routeIn, 'Adja meg a menetvonalat.');
    if (!S.use_start) return bad('', start.input, 'Adja meg az igénybevétel kezdetét.');
    if (!S.use_end) return bad('', end.input, 'Adja meg az igénybevétel végét.');
    if (new Date(S.use_end) <= new Date(S.use_start)) return bad('', end.input, 'Az igénybevétel vége a kezdete után legyen.');
    if (!S.vehicle_type) return bad('', vehBox, 'Válasszon gépjármű-típust.');
    if (S.equipment.some((e) => !e.name.trim())) return bad('', eqList, 'Nevezze meg az egyéb eszközt, vagy távolítsa el.');
    if (!S.phone.trim()) return bad('', phoneIn, 'Adja meg a telefonszámot.');
    return true;
  }

  /* --- lezárás → összesítő → véglegesítés --- */
  async function close() {
    if (!validate()) return;
    const ok1 = await confirmDialog({ title: 'Igény lezárása', message: 'Az űrlap szerkesztését lezárja, és megjelenik az igény összesítője. Folytatja?', confirmText: 'Igen, lezárom' });
    if (!ok1) return;
    summary();
  }
  function summaryRows() {
    const eq = S.equipment.map((e) => `${e.name}: ${e.qty} db`).join(', ');
    return [
      ['Feladat jellege', S.task_type === 'egyéb' ? `egyéb – ${S.task_type_other}` : S.task_type],
      ['Igénylő / kapcsolattartó', `${[S.contact_rank, S.contact_name].filter(Boolean).join(' ')} · ${S.contact_email}`],
      ['Szervezeti elem', S.org_unit], ['Kiállás helye', S.pickup_place], ['Kiállás ideje', fmtDT(S.pickup_at)], ['Menetvonal', S.route],
      ['Igénybevétel kezdete', fmtDT(S.use_start)], ['Igénybevétel vége', fmtDT(S.use_end)], ['Szállítandó személyek száma', String(S.passengers)],
      ['Igényelt gépjármű', `${S.vehicle_type} × ${S.vehicle_count}`], ['Eszközök', eq || '–'], ['Megjegyzés', S.note || '–'], ['Igénylő telefonszáma', S.phone]];
  }
  function summary() {
    const mine = user()?.email;
    const copy = h('input', { type: 'checkbox', checked: true });
    const submit = h('button', { class: 'btn primary', type: 'button' }, ic('check'), 'Igény véglegesítése');
    let sh;
    submit.onclick = async () => {
      const ok = await confirmDialog({ title: 'Végleges beküldés', message: 'Az igény véglegesítés után már nem módosítható, és a diszpécserhez kerül. Biztosan véglegesíti?', confirmText: 'Igen, véglegesítem' });
      if (!ok) return;
      submit.disabled = true;
      try {
        const body = { ...S, equipment: S.equipment.map(({ name, qty }) => ({ name, qty })), send_copy: copy.checked };
        const r = await api('/requests', { method: 'POST', body });
        try { remember.checked ? localStorage.setItem(phoneKey, S.phone) : localStorage.removeItem(phoneKey); localStorage.removeItem(draftKey()); } catch { /* ignore */ }
        sh.close(); success(r, copy.checked);
      } catch (e) { submit.disabled = false; toast(e.message, 'err', 7000); }
    };
    sh = openSheet(h('div', null, h('h3', null, 'Igény összesítő'),
      h('p', { class: 'hint', style: { marginTop: '-4px' } }, 'Kérjük, ellenőrizze az adatokat. A „Igény véglegesítése” gombbal küldi be az igényt.'),
      kvTable(summaryRows()),
      h('label', { class: 'check', style: { margin: '16px 0 4px' } }, copy, h('span', null, 'Összesítő másolatának küldése a saját e-mail címemre', mine ? h('b', null, ` (${mine})`) : '')),
      h('div', { class: 'row end', style: { marginTop: '16px' } }, h('button', { class: 'btn', type: 'button', onclick: () => sh.close() }, 'Vissza a szerkesztéshez'), submit)), { cls: 'wide', dismiss: true });
  }
  function success(r, copyWanted) {
    const mailNote = !copyWanted ? null : r.copy?.ok ? h('p', { class: 'hint' }, 'Az összesítő másolatát elküldtük a megadott e-mail címre.')
      : h('p', { class: 'hint', style: { color: 'var(--warn)' } }, 'Az igény rögzítve, de a másolat e-mailt most nem sikerült elküldeni.');
    root.replaceChildren(h('div', { class: 'glass done', style: { maxWidth: '560px', margin: '40px auto' } },
      h('div', { class: 'ring' }, ic('check')), h('h1', { style: { fontSize: '1.9rem' } }, 'Igény véglegesítve'),
      h('p', null, 'Igényszám: ', h('b', null, r.request.req_no)), h('p', { class: 'hint' }, 'A diszpécser a feldolgozás után e-mailben kérheti az igény megerősítését.'), mailNote,
      h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '18px' } },
        h('button', { class: 'btn primary', onclick: () => nav('#/new?fresh=' + Date.now()) }, ic('plus'), 'Új igény'),
        h('button', { class: 'btn', onclick: () => nav('#/my') }, ic('list'), 'Igényeim'))));
  }

  /* --- összeállítás --- */
  root.append(
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Új gépjárműigény'), h('p', null, 'Töltse ki az űrlapot, majd az „Igény lezárása” gombbal véglegesítse.')),
      h('button', { class: 'btn sm', type: 'button', onclick: reset }, ic('refresh'), 'Űrlap ürítése')),
    h('div', { class: 'form' },
      sec(1, 'A feladat jellege', typePills, otherField),
      sec(2, 'Igénylő és szervezeti elem',
        h('div', { class: 'cols' },
          fld('Igénylő kapcsolattartó neve', text('contact_name', 'Vezetéknév Keresztnév', { autocomplete: 'name' }), true, 'contact_name'),
          fld('Rendfokozat', (() => { const i = text('contact_rank', 'pl. őrnagy', { list: 'ranks' }); return i; })(), false),
          fld('E-mail cím', text('contact_email', 'nev@uni-nke.hu', { type: 'email', inputmode: 'email', autocomplete: 'email' }), true, 'contact_email')),
        h('datalist', { id: 'ranks' }, RANKS.map((r) => h('option', { value: r }))),
        h('div', { style: { marginTop: '16px' } }, fld('Szervezeti elem', text('org_unit', 'pl. NKE HHK ÖHT'), true, 'org_unit'))),
      sec(3, 'Kiállás, útvonal és időpontok',
        h('div', { class: 'cols' },
          fld('Kiállás helye', h('div', { class: 'with-btn' }, placeIn, placeMap)),
          pickup.el),
        h('div', { style: { marginTop: '16px' } }, fld('Menetvonal', h('div', { class: 'with-btn' }, routeIn, routeMap))),
        h('div', { class: 'cols', style: { marginTop: '16px' } }, start.el, end.el)),
      sec(4, 'Szállítandó személyek és gépjármű',
        h('div', { class: 'numrow' }, h('div', { class: 'field' }, h('label', null, 'Szállítandó személyek száma'), h('div', { class: 'row' }, pax, paxLabel, h('span', { class: 'hint' }, 'fő'))),
          h('div', { class: 'field' }, h('label', null, 'Gépjárművek száma'), stepper)),
        h('div', { class: 'field', style: { marginTop: '18px' } }, h('label', null, 'Igényelt gépjármű típusa', h('span', { class: 'req' }, ' *')), vehBox)),
      sec(5, 'Szállítandó eszközök', h('p', { class: 'hint', style: { marginTop: '-6px' } }, 'Válassza ki az eszközt, majd a vízszintes számlap görgetésével adja meg a mennyiséget.'), eqPills, eqList),
      sec(6, 'Megjegyzés és elérhetőség',
        h('div', { class: 'cols' }, fld('Megjegyzés', noteIn, false), h('div', { class: 'field' }, h('label', null, 'Igénylő telefonszáma', h('span', { class: 'req' }, ' *')), phoneIn,
          h('label', { class: 'check', style: { marginTop: '8px' } }, remember, h('span', null, 'Telefonszám megjegyzése ezen az eszközön'))))))
    , h('div', { class: 'stickybar' }, h('div', { class: 'inner glass strong' }, h('span', { class: 'hint' }, '* kötelező mező · a piszkozat automatikusan mentődik'),
      h('button', { class: 'btn primary lg', type: 'button', onclick: close }, ic('lock'), 'Igény lezárása'))));
  return root;
}
