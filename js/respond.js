import { h, ic, fmtDT, reqType, eqText, contactText } from './util.js';
import { api } from './api.js';
import { initTheme, themeButton } from './ui.js';
import { kvTable, detailRows, statusBadge } from './render.js';
initTheme();
const q = new URLSearchParams(location.search); const t = q.get('t') || ''; const pre = q.get('a');
const app = document.getElementById('app');
const card = (...k) => h('div', { class: 'glass', style: { width: 'min(640px,100%)', padding: '28px', borderRadius: '28px' } }, h('div', { style: { float: 'right' } }, themeButton()),
  h('div', { class: 'brand', style: { paddingLeft: 0, marginBottom: '14px' } }, h('img', { class: 'logo', src: '/assets/nke-logo.png', alt: 'NKE', width: 40, height: 40 }), 'HHKcar'), ...k);
function message(icon, title, text, tone) {
  app.replaceChildren(card(h('div', { style: { textAlign: 'center', padding: '14px 0' } }, h('div', { class: 'ring', style: { width: '84px', height: '84px', borderRadius: '50%', margin: '0 auto 16px', display: 'grid', placeItems: 'center', fontSize: '2.2rem', background: tone === 'bad' ? 'var(--red)' : 'linear-gradient(135deg,var(--accent2),var(--accent))', color: tone === 'bad' ? '#fff' : 'var(--accent-ink)' } }, ic(icon)), h('h1', { style: { fontSize: '1.7rem', marginBottom: '8px' } }, title), h('p', { class: 'hint' }, text))));
}
async function main() {
  if (!t) return message('x', 'Érvénytelen hivatkozás', 'Kérjük, az e-mailben kapott gombra kattintson.', 'bad');
  let info;
  try { info = await api('/public/respond-info?t=' + encodeURIComponent(t), { auth: false }); }
  catch (e) { return message('x', 'A hivatkozás nem érvényes', e.message, 'bad'); }
  const r = info.request;
  if (!info.actionable) return message('info', 'Erre az igényre már érkezett válasz', `${r.req_no} – jelenlegi állapot: ${{ confirmed: 'megerősítve', deleted: 'törölve', delete_requested: 'törlést kért (a törlésről a diszpécser dönt)', submitted: 'beküldve', confirm_pending: 'megerősítésre vár (a hivatkozás újabb levéllel lecserélődött)' }[r.status] || r.status}.`);
  const act = async (a) => {
    btns.forEach((b) => (b.disabled = true));
    try { const x = await api('/public/respond', { method: 'POST', body: { t, action: a }, auth: false }); message('check', a === 'confirm' ? 'Az igényt megerősítette' : 'A törlési kérését rögzítettük', a === 'confirm' ? `${x.req_no} – köszönjük a visszajelzést. A diszpécser értesül a döntéséről.` : `${x.req_no} – az igény törléséről a diszpécser dönt, kérését jelezzük neki.`); }
    catch (e) { btns.forEach((b) => (b.disabled = false)); err.textContent = e.message; }
  };
  const c = h('button', { class: 'btn primary lg', onclick: () => act('confirm') }, ic('check'), 'Igény megerősítése');
  const d = h('button', { class: 'btn danger lg', onclick: () => act('delete') }, ic('trash'), 'Törlés kérése');
  const btns = [c, d]; const err = h('div', { class: 'err', style: { marginTop: '8px' } });
  app.replaceChildren(card(h('h1', { style: { fontSize: '1.6rem', margin: '4px 0 6px' } }, 'Kérjük, jelezze vissza az igényt'), h('p', { class: 'hint', style: { marginTop: 0 } }, 'Ellenőrizze az adatokat, majd válasszon.'), kvTable(detailRows(r)),
    h('div', { class: 'row', style: { marginTop: '18px' } }, pre === 'delete' ? [d, c] : [c, d]), err));
}
main();
