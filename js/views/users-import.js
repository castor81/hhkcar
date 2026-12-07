import { h, ic, genPin, loadScript, download } from '../util.js';
import { api } from '../api.js';
import { toast, confirmDialog } from '../ui.js';

const EXCELJS = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
const MAX_ROWS = 500;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const HEAD = ['E-mail cím', 'Név', 'Rendfokozat', 'Szervezeti elem'];
const lib = async () => { await loadScript(EXCELJS); return window.ExcelJS; };
const cellText = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('').trim();
    if (v.text != null) return String(v.text).replace(/^mailto:/i, '').trim();
    if (v.result != null) return String(v.result).trim();
    if (v instanceof Date) return v.toISOString();
  }
  return String(v).trim();
};
const stamp = () => new Date().toISOString().slice(0, 10);

/* Mintaexcel */
export async function downloadSample() {
  const X = await lib(); const wb = new X.Workbook(); wb.creator = 'HHKcar';
  const ws = wb.addWorksheet('Felhasználók');
  ws.columns = [{ header: HEAD[0], width: 34 }, { header: HEAD[1], width: 28 }, { header: HEAD[2], width: 18 }, { header: HEAD[3], width: 30 }];
  [['minta.bela@example.hu', 'Minta Béla', 'őrnagy', 'NKE HHK KTVK'], ['kiss.pal@example.hu', 'Kiss Pál', 'százados', 'NKE HHK Logisztika'], ['toth.anna@example.hu', 'Tóth Anna', 'főhadnagy', 'NKE HHK Oktatás']].forEach((r) => ws.addRow(r));
  const hr = ws.getRow(1); hr.height = 24;
  hr.eachCell((c) => { c.font = { bold: true, color: { argb: 'FF1A1505' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9C75A' } }; c.alignment = { vertical: 'middle' }; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const g = wb.addWorksheet('Útmutató'); g.getColumn(1).width = 110;
  ['HHKcar – felhasználók importálása', '', '1. Töltse ki a „Felhasználók” munkalapot: soronként egy felhasználó. A példasorokat írja felül vagy törölje.', '2. Kötelező az E-mail cím; a Név, a Rendfokozat és a Szervezeti elem ajánlott.', '3. A fejléc első sora maradjon meg (az oszlopok sorrendje is: E-mail, Név, Rendfokozat, Szervezeti elem).', '4. A HHKcar „Felhasználók” oldalán kattintson az „Excel feltöltése” gombra. A rendszer PIN-kódot generál minden sorhoz.', '5. Soronként indítható a „Regisztráció” vagy a „Regisztráció + kiküldés”; legfeljebb ' + MAX_ROWS + ' sor tölthető fel egyszerre.', '', 'A példában szereplő címek kitalált adatok.'].forEach((t, i) => { const r = g.addRow([t]); if (i === 0) r.font = { bold: true, size: 14 }; r.alignment = { wrapText: true }; });
  download(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `HHKcar_felhasznalo_import_minta_${stamp()}.xlsx`);
}

/* Excel beolvasás */
async function parseFile(file) {
  const X = await lib(); const wb = new X.Workbook(); await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0]; if (!ws) throw new Error('Az Excel fájl nem tartalmaz munkalapot.');
  const rows = []; ws.eachRow({ includeEmpty: false }, (row) => { const v = []; for (let c = 1; c <= 8; c++) v.push(cellText(row.getCell(c).value)); rows.push(v); });
  if (!rows.length) throw new Error('A munkalap üres.');
  let map = { email: 0, name: 1, rank: 2, org: 3 }, start = 0;
  const hi = rows.slice(0, 5).findIndex((r) => r.some((c) => /e-?mail/i.test(c)));
  if (hi >= 0) {
    const r = rows[hi]; const find = (re, d) => { const i = r.findIndex((c) => re.test(c)); return i >= 0 ? i : d; };
    map = { email: find(/e-?mail/i, 0), name: find(/^(n[eé]v|felhaszn)/i, 1), rank: find(/rendfok/i, 2), org: find(/szervezet/i, 3) }; start = hi + 1;
  }
  return rows.slice(start).map((r) => ({ email: (r[map.email] || '').toLowerCase(), name: r[map.name] || '', rank: r[map.rank] || '', org: r[map.org] || '' })).filter((r) => r.email || r.name || r.rank || r.org);
}

export function importPanel({ getUsers, reload }) {
  let staged = [], seq = 0;
  const fileIn = h('input', { type: 'file', accept: '.xlsx', hidden: true });
  const listEl = h('div', { class: 'imp-list' });
  const summary = h('span', { class: 'hint' });
  const bar = h('div', { class: 'row imp-bar', hidden: true });
  const root = h('section', { class: 'glass sec imp' });

  const problem = (r) => {
    if (!EMAIL.test(r.email)) return r.email ? 'Érvénytelen e-mail cím' : 'Hiányzó e-mail cím';
    if (staged.some((o) => o !== r && o.email === r.email && o.state !== 'removed')) return 'Többször szerepel a listában';
    if (r.state === 'ready' && (getUsers() || []).some((u) => (u.email || u.login_id || '').toLowerCase() === r.email)) return 'Már regisztrálva van';
    return '';
  };
  const refreshAll = () => {
    staged.forEach((r) => r.refresh());
    const done = staged.filter((r) => r.state === 'done').length, bad = staged.filter((r) => r.state === 'ready' && problem(r)).length;
    summary.textContent = `${staged.length} sor · ${done} regisztrálva · ${bad} javítandó`;
    bar.hidden = !staged.length; resultBtn.hidden = !done;
  };

  async function doRegister(r, send) {
    if (r.state !== 'ready' || problem(r)) return false;
    r.state = 'busy'; r.refresh();
    try {
      const res = await api('/users', { method: 'POST', body: { email: r.email, name: r.name, rank: r.rank, org_unit: r.org, pin: r.pin, send } });
      r.state = 'done'; r.id = res.user.id; r.sent = send ? !!res.mail?.ok : null; r.err = send && !res.mail?.ok ? 'A levél nem ment ki – adja át a PIN-kódot más úton.' : '';
      refreshAll(); reload(); return true;
    } catch (e) { r.state = 'ready'; r.err = e.message; refreshAll(); toast(`${r.email}: ${e.message}`, 'err', 6000); return false; }
  }
  async function doSend(r) {
    r.state = 'busy'; r.refresh();
    try { const res = await api(`/users/${r.id}/reset-pin`, { method: 'POST', body: { pin: r.pin, send: true } }); r.sent = !!res.mail?.ok; r.err = r.sent ? '' : 'A levél nem ment ki.'; }
    catch (e) { r.err = e.message; }
    r.state = 'done'; refreshAll();
  }

  function rowEl(r) {
    const f = (k, ph, extra = {}) => { const i = h('input', { class: 'input', value: r[k], placeholder: ph, 'aria-label': ph, ...extra, oninput: () => { r[k] = k === 'email' ? i.value.trim().toLowerCase() : i.value; refreshAll(); } }); return i; };
    const inEmail = f('email', 'E-mail cím', { type: 'email', inputmode: 'email' }), inName = f('name', 'Név'), inRank = f('rank', 'Rendfokozat', { list: 'rk' }), inOrg = f('org', 'Szervezeti elem');
    const pinEl = h('div', { class: 'imp-pin', title: 'Generált PIN-kód' }, r.pin);
    const dice = h('button', { class: 'iconbtn sm', type: 'button', title: 'Új PIN', 'aria-label': 'Új PIN', onclick: () => { r.pin = genPin(); pinEl.textContent = r.pin; } }, ic('dice'));
    const state = h('div', { class: 'imp-state' });
    const bReg = h('button', { class: 'btn sm pulse', type: 'button', onclick: () => doRegister(r, false) }, ic('check'), 'Regisztráció');
    const bSend = h('button', { class: 'btn sm primary pulse', type: 'button', onclick: () => doRegister(r, true) }, ic('send'), 'Regisztráció + kiküldés');
    const bMail = h('button', { class: 'btn sm primary', type: 'button', onclick: () => doSend(r) }, ic('mail'), 'Kiküldés');
    const bDel = h('button', { class: 'iconbtn sm', type: 'button', title: 'Sor eltávolítása', 'aria-label': 'Sor eltávolítása', onclick: () => { r.state = 'removed'; staged = staged.filter((x) => x !== r); el.remove(); refreshAll(); } }, ic('trash'));
    const el = h('div', { class: 'imp-row' }, h('div', { class: 'imp-no' }, String(r.no)), h('div', { class: 'imp-f' }, inEmail), h('div', { class: 'imp-f' }, inName), h('div', { class: 'imp-f' }, inRank), h('div', { class: 'imp-f' }, inOrg),
      h('div', { class: 'imp-pinbox' }, pinEl, dice), state, h('div', { class: 'imp-act' }, bReg, bSend, bMail, bDel));
    r.refresh = () => {
      const p = r.state === 'ready' ? problem(r) : '';
      const busy = r.state === 'busy', done = r.state === 'done';
      el.classList.toggle('done', done); el.classList.toggle('bad', !!p || (!!r.err && !done));
      [inEmail, inName, inRank, inOrg].forEach((i) => (i.disabled = busy || done)); dice.disabled = busy || done;
      bReg.hidden = bSend.hidden = done; bReg.disabled = bSend.disabled = busy || !!p; bReg.classList.toggle('pulse', !busy && !p); bSend.classList.toggle('pulse', !busy && !p);
      bMail.hidden = !(done && r.sent !== true); bMail.disabled = busy; bDel.hidden = done || busy;
      state.textContent = busy ? 'Folyamatban…' : done ? (r.sent === true ? 'Regisztrálva, kiküldve' : r.err || 'Regisztrálva') : (p || r.err || 'Regisztrációra vár');
      state.className = 'imp-state ' + (done ? (r.err ? 'warn' : 'ok') : (p || r.err) ? 'err' : '');
    };
    r.el = el; return el;
  }

  async function onFile(file) {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) return toast('Kérjük, .xlsx formátumú Excel fájlt töltsön fel.', 'warn');
    try {
      const rows = await parseFile(file);
      if (!rows.length) return toast('Nem található felhasználói sor a fájlban.', 'warn');
      if (rows.length > MAX_ROWS) toast(`Legfeljebb ${MAX_ROWS} sor tölthető fel – a többit kihagytuk.`, 'warn', 7000);
      staged = rows.slice(0, MAX_ROWS).map((x) => ({ ...x, pin: genPin(), state: 'ready', id: null, sent: null, err: '', no: ++seq }));
      listEl.replaceChildren(h('div', { class: 'imp-head' }, h('span'), ...['E-mail cím', 'Név', 'Rendfokozat', 'Szervezeti elem', 'PIN-kód'].map((t) => h('span', null, t))), ...staged.map(rowEl));
      refreshAll(); toast(`${staged.length} sor beolvasva – ellenőrizze, majd indítsa a regisztrációt soronként.`);
    } catch (e) { toast(e.message || 'Az Excel fájl nem olvasható.', 'err', 7000); }
    fileIn.value = '';
  }
  fileIn.onchange = () => onFile(fileIn.files[0]);

  const allBtn = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    const todo = staged.filter((r) => r.state === 'ready' && !problem(r));
    if (!todo.length) return toast('Nincs regisztrálható sor.', 'warn');
    if (!(await confirmDialog({ title: 'Összes sor regisztrálása', message: `${todo.length} felhasználó regisztrálása és a belépési adatok kiküldése e-mailben. Folytatja?`, confirmText: 'Igen, indítsa' }))) return;
    allBtn.disabled = true; let ok = 0;
    for (const r of todo) { if (await doRegister(r, true)) ok++; }
    allBtn.disabled = false; toast(`${ok}/${todo.length} felhasználó regisztrálva.`, ok === todo.length ? 'ok' : 'warn', 6000);
  } }, ic('send'), 'Összes: regisztráció + kiküldés');
  const resultBtn = h('button', { class: 'btn', type: 'button', hidden: true, onclick: async () => {
    const X = await lib(); const wb = new X.Workbook(); const ws = wb.addWorksheet('Eredmény');
    ws.columns = [{ header: 'E-mail cím', width: 34 }, { header: 'Név', width: 26 }, { header: 'Rendfokozat', width: 16 }, { header: 'Szervezeti elem', width: 28 }, { header: 'PIN-kód', width: 12 }, { header: 'Állapot', width: 28 }];
    staged.filter((r) => r.state === 'done').forEach((r) => ws.addRow([r.email, r.name, r.rank, r.org, r.pin, r.sent === true ? 'regisztrálva, kiküldve' : 'regisztrálva, nincs kiküldve']));
    ws.getRow(1).font = { bold: true }; ws.getColumn(5).numFmt = '@';
    ws.addRow([]); ws.addRow(['A fájl PIN-kódokat tartalmaz – biztonságosan őrizze, használat után törölje.']);
    download(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `HHKcar_regisztralt_felhasznalok_${stamp()}.xlsx`);
  } }, ic('download'), 'Eredmény letöltése (PIN-ekkel)');
  const clearBtn = h('button', { class: 'btn', type: 'button', onclick: () => { staged = []; listEl.replaceChildren(); refreshAll(); } }, ic('trash'), 'Lista törlése');
  bar.append(summary, h('span', { class: 'grow' }), resultBtn, clearBtn, allBtn);

  const drop = h('div', { class: 'imp-drop', tabindex: 0, role: 'button', 'aria-label': 'Excel fájl feltöltése', onclick: () => fileIn.click(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } },
    ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); onFile(e.dataTransfer.files[0]); } },
    ic('download'), h('div', null, h('b', null, 'Excel (.xlsx) feltöltése'), h('div', { class: 'hint' }, 'Húzza ide a fájlt, vagy kattintson. Oszlopok: E-mail cím, Név, Rendfokozat, Szervezeti elem.')));
  root.append(h('h2', null, ic('users'), 'Felhasználók importálása Excelből'),
    h('div', { class: 'row', style: { alignItems: 'stretch' } }, h('div', { style: { flex: '1 1 340px' } }, drop),
      h('div', { style: { display: 'flex', alignItems: 'center' } }, h('button', { class: 'btn', type: 'button', onclick: () => downloadSample().catch((e) => toast(e.message, 'err')) }, ic('file'), 'Mintaexcel letöltése'))),
    fileIn, bar, listEl);
  root.refreshAll = refreshAll;
  return root;
}
