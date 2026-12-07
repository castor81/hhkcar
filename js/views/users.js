import { h, ic, genPin, fmtDT } from '../util.js';
import { api } from '../api.js';
import { RANKS } from '../config.js';
import { toast, openSheet, confirmDialog } from '../ui.js';
import { user } from '../api.js';
import { roleBadge } from '../render.js';
import { importPanel } from './users-import.js';

export function usersView() {
  const isMaster = user().role === 'master';
  const root = h('div', { class: 'view' });
  let users = [], pin = genPin();
  const list = h('div');

  /* ---------- regisztráció ---------- */
  const inp = (ph, attrs = {}) => h('input', { class: 'input', placeholder: ph, ...attrs });
  const email = inp('nev@uni-nke.hu', { type: 'email', inputmode: 'email', autocomplete: 'off' });
  const name = inp('Vezetéknév Keresztnév');
  const rank = inp('pl. őrnagy', { list: 'rk' });
  const org = inp('pl. NKE HHK ÖHT');
  const pinEl = h('div', { class: 'pinbig', 'aria-live': 'polite' }, pin);
  const regen = () => { pin = genPin(); pinEl.textContent = pin; };

  function showCreds(u, pinv, mail) {
    let sh;
    const send = h('button', { class: 'btn primary', type: 'button' }, ic('mail'), 'Belépési adatok kiküldése e-mailben');
    const state = h('p', { class: 'hint' });
    const setState = (m) => { state.textContent = m ? (m.ok ? 'A belépési adatokat elküldtük e-mailben.' : 'A levél nem ment ki (e-mail szolgáltatás) – adja át a PIN-kódot más úton.') : ''; state.style.color = m && !m.ok ? 'var(--warn)' : ''; };
    setState(mail);
    send.onclick = async () => {
      send.disabled = true;
      try { const r = await api(`/users/${u.id}/reset-pin`, { method: 'POST', body: { pin: pinv, send: true } }); setState(r.mail); r.mail?.ok ? toast('Belépési adatok elküldve.') : toast('A levél nem ment ki.', 'warn'); }
      catch (e) { toast(e.message, 'err'); }
      send.disabled = false;
    };
    sh = openSheet(h('div', null, h('h3', null, 'Felhasználó regisztrálva'),
      h('p', null, h('b', null, u.name || u.email), ' · ', u.email), h('div', { class: 'pinbig' }, pinv),
      h('p', { class: 'hint' }, 'A PIN-kód csak most látható, a rendszer nem őrzi olvasható formában. A felhasználó belépés után módosíthatja.'), state,
      h('div', { class: 'row end', style: { marginTop: '14px' } }, h('button', { class: 'btn', onclick: () => { navigator.clipboard?.writeText(pinv); toast('PIN másolva.'); } }, ic('copy'), 'PIN másolása'), send,
        h('button', { class: 'btn', onclick: () => sh.close() }, 'Kész'))));
  }
  async function register(send) {
    const em = email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) { email.classList.add('bad'); email.focus(); return toast('Adjon meg érvényes e-mail címet.', 'err'); }
    email.classList.remove('bad');
    try {
      const r = await api('/users', { method: 'POST', body: { email: em, name: name.value, rank: rank.value, org_unit: org.value, pin, send } });
      toast('Felhasználó regisztrálva.'); showCreds(r.user, r.pin, r.mail);
      [email, name, rank, org].forEach((i) => (i.value = '')); regen(); load();
    } catch (e) { toast(e.message, 'err', 6000); }
  }

  /* ---------- tömeges regisztráció ---------- */
  const bulk = h('textarea', { class: 'input', rows: 5, placeholder: 'egy sor = egy felhasználó\nemail ; név ; rendfokozat ; szervezeti elem\npl.: nev@uni-nke.hu ; Minta Béla ; őrnagy ; NKE HHK ÖHT' });
  const bulkSend = h('input', { type: 'checkbox' });
  const bulkOut = h('div');
  async function runBulk() {
    const lines = bulk.value.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return toast('Adjon meg legalább egy sort.', 'warn');
    if (!(await confirmDialog({ title: 'Tömeges regisztráció', message: `${lines.length} felhasználó regisztrálása${bulkSend.checked ? ' és a belépési adatok kiküldése' : ''}. Folytatja?`, confirmText: 'Igen, indítsa' }))) return;
    const rows = [];
    for (const l of lines) {
      const [em, nm, rk, og] = l.split(/[;\t]/).map((s) => s.trim());
      try { const r = await api('/users', { method: 'POST', body: { email: em, name: nm, rank: rk, org_unit: og, pin: genPin(), send: bulkSend.checked } }); rows.push([em, r.pin, bulkSend.checked ? (r.mail?.ok ? 'kiküldve' : 'levél sikertelen') : 'nincs kiküldve', '']); }
      catch (e) { rows.push([em || l, '', 'hiba', e.message]); }
    }
    bulkOut.replaceChildren(h('p', { class: 'hint' }, 'A PIN-kódok csak most láthatók – mentse el az eredményt, ha szükséges.'),
      h('table', { class: 'kv' }, h('tbody', null, rows.map((r) => h('tr', null, h('td', null, r[0]), h('td', { style: { fontFamily: 'monospace' } }, r[1]), h('td', null, r[2]), h('td', { class: 'err' }, r[3]))))));
    load();
  }

  /* ---------- lista ---------- */
  async function act(u, kind) {
    try {
      if (kind === 'delete') {
        if (!(await confirmDialog({ title: 'Felhasználó törlése', message: `${u.name ? u.name + ' – ' : ''}${u.email}: a fiók véglegesen törlődik, nem tud többé belépni. A korábban rögzített igényei megmaradnak. A művelet nem vonható vissza, a napló megőrzi a tényét.`, confirmText: 'Igen, törlöm', danger: true }))) return;
        const r = await api(`/users/${u.id}/delete`, { method: 'POST', body: {} }); toast('Felhasználó törölve.'); load(); return r;
      }
      if (kind === 'toggle') { await api(`/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } }); toast(u.active ? 'Fiók letiltva.' : 'Fiók engedélyezve.'); load(); }
      else {
        const send = kind === 'send';
        if (!(await confirmDialog({ title: 'Új PIN generálása', message: `${u.email} régi PIN-kódja érvénytelen lesz.${send ? ' Az új PIN-t e-mailben kiküldjük.' : ' Az új PIN-t a képernyőn mutatjuk meg.'}`, confirmText: 'Igen' }))) return;
        const r = await api(`/users/${u.id}/reset-pin`, { method: 'POST', body: { send } });
        showCreds(u, r.pin, r.mail); load();
      }
    } catch (e) { toast(e.message, 'err'); }
  }
  function draw() {
    list.replaceChildren(h('div', { class: 'tablewrap glass' }, h('table', { class: 'grid', style: { minWidth: '900px' } },
      h('thead', null, h('tr', null, ...['Név', 'E-mail / azonosító', 'Szerep', 'Szervezeti elem', 'Utolsó belépés', 'Állapot', 'Műveletek'].map((t) => h('th', null, t)))),
      h('tbody', null, users.map((u) => h('tr', { class: 'req', style: { cursor: 'default' } },
        h('td', { 'data-l': 'Név' }, h('b', null, u.name || '–'), u.rank ? h('span', { class: 'sub' }, u.rank) : null),
        h('td', { 'data-l': 'E-mail' }, u.email || u.login_id), h('td', { 'data-l': 'Szerep' }, roleBadge(u.role)), h('td', { 'data-l': 'Szervezet' }, u.org_unit || '–'),
        h('td', { 'data-l': 'Utolsó belépés', class: 'nowrap' }, u.last_login ? fmtDT(u.last_login) : 'még nem lépett be'),
        h('td', { 'data-l': 'Állapot' }, h('span', { class: 'badge ' + (u.active ? 'confirmed' : 'deleted') }, u.active ? 'Aktív' : 'Letiltva'), u.locked_until && new Date(u.locked_until) > new Date() ? h('span', { class: 'sub' }, 'zárolva') : null),
        h('td', { class: 'act', style: { position: 'static', background: 'none' } }, u.role === 'user' ? h('div', { class: 'row', style: { flexWrap: 'nowrap' } },
          isMaster ? [h('button', { class: 'btn sm', onclick: () => act(u, 'send') }, ic('mail'), 'Új PIN + kiküldés'), h('button', { class: 'btn sm', onclick: () => act(u, 'show') }, ic('key'), 'Új PIN'),
            h('button', { class: 'btn sm ' + (u.active ? 'danger' : 'ok'), onclick: () => act(u, 'toggle') }, u.active ? 'Tiltás' : 'Engedélyezés')] : null,
          h('button', { class: 'btn sm danger', title: 'Felhasználó törlése', 'aria-label': 'Felhasználó törlése', onclick: () => act(u, 'delete') }, ic('trash'), 'Törlés')) : h('span', { class: 'hint' }, 'saját jelszavát módosítja'))))))));
  }
  async function load() { try { users = (await api('/users')).users; draw(); } catch (e) { list.replaceChildren(h('div', { class: 'glass empty', style: { color: 'var(--danger)' } }, e.message)); } }

  root.append(
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Felhasználók'), h('p', null, isMaster ? 'Regisztráció automatikus PIN-generálással; a belépési adatokat e-mailben küldheti ki.' : 'A regisztrált felhasználók listája – a fiók törölhető.'))),
    !isMaster ? null : h('section', { class: 'glass sec' }, h('h2', null, ic('user'), 'Új felhasználó regisztrálása'),
      h('div', { class: 'cols' }, h('div', { class: 'field' }, h('label', null, 'E-mail cím', h('span', { class: 'req' }, ' *')), email), h('div', { class: 'field' }, h('label', null, 'Név'), name), h('div', { class: 'field' }, h('label', null, 'Rendfokozat'), rank), h('div', { class: 'field' }, h('label', null, 'Szervezeti elem'), org)),
      h('datalist', { id: 'rk' }, RANKS.map((r) => h('option', { value: r }))),
      h('div', { class: 'row', style: { marginTop: '16px', alignItems: 'stretch' } },
        h('div', { style: { flex: '1 1 260px' } }, h('div', { class: 'lbl', style: { marginBottom: '6px' } }, 'Generált PIN-kód'), pinEl),
        h('div', { class: 'row', style: { flex: '1 1 300px', alignContent: 'flex-end', justifyContent: 'flex-end' } },
          h('button', { class: 'btn', type: 'button', onclick: regen }, ic('dice'), 'Új PIN'),
          h('button', { class: 'btn', type: 'button', onclick: () => register(false) }, ic('check'), 'Regisztráció'),
          h('button', { class: 'btn primary', type: 'button', onclick: () => register(true) }, ic('send'), 'Regisztráció + kiküldés')))),
    !isMaster ? null : importPanel({ getUsers: () => users, reload: load }),
    !isMaster ? null : h('details', { class: 'glass deleted-sec', style: { marginBottom: '16px' } }, h('summary', null, ic('users'), 'Tömeges regisztráció (címlista beillesztése)'),
      h('div', { style: { padding: '16px' } }, bulk, h('div', { class: 'row', style: { marginTop: '10px' } }, h('label', { class: 'check' }, bulkSend, 'Belépési adatok kiküldése e-mailben'), h('span', { class: 'grow' }), h('button', { class: 'btn primary', onclick: runBulk }, ic('plus'), 'Regisztráció indítása')), bulkOut)),
    list);
  load();
  return root;
}
