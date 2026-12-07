import { h, ic, initials } from './util.js';
import { api, getSession, setSession, user } from './api.js';
import { VERSION, VERSION_DATE, ROLE } from './config.js';
import { initTheme, themeButton, toast, openSheet } from './ui.js';
import { loginView } from './views/login.js';

const app = document.getElementById('app');
initTheme();
let mailConfigured = true;

export const nav = (hash) => { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; };

const NAV = {
  user: [['#/new', 'plus', 'Új igény'], ['#/my', 'list', 'Igényeim']],
  dispatcher: [['#/dispatch', 'list', 'Igénylista'], ['#/users', 'users', 'Felhasználók'], ['#/new', 'plus', 'Új igény']],
  master: [['#/dispatch', 'list', 'Igénylista'], ['#/users', 'users', 'Felhasználók'], ['#/audit', 'scroll', 'Napló'], ['#/analytics', 'chart', 'Analitika'], ['#/new', 'plus', 'Új igény']],
};
const HOME = { user: '#/new', dispatcher: '#/dispatch', master: '#/dispatch' };
const VIEWS = {
  new: async () => (await import('./views/form.js')).formView,
  my: async () => (await import('./views/myreq.js')).myReqView,
  dispatch: async () => (await import('./views/dispatch.js')).dispatchView,
  users: async () => (await import('./views/users.js')).usersView,
  audit: async () => (await import('./views/audit.js')).auditView,
  analytics: async () => (await import('./views/analytics.js')).analyticsView,
};
const ALLOWED = { user: ['new', 'my'], dispatcher: ['dispatch', 'users', 'new'], master: ['dispatch', 'users', 'audit', 'analytics', 'new'] };

function changePasswordDialog() {
  const u = user(); const isUser = u.role === 'user';
  const eyeField = (ph, ac) => {
    const i = h('input', { class: 'input', type: 'password', placeholder: ph, autocomplete: ac, 'aria-label': ph, ...(isUser ? { inputmode: 'numeric', maxlength: 6 } : {}) });
    const b = h('button', { class: 'eye', type: 'button', 'aria-label': 'Megjelenítés', onclick: () => { const sh2 = i.type === 'password'; i.type = sh2 ? 'text' : 'password'; b.replaceChildren(ic(sh2 ? 'eyeOff' : 'eye')); } }, ic('eye'));
    return { i, w: h('div', { class: 'field', style: { marginBottom: '12px' } }, h('div', { class: 'inwrap' }, ic('lock'), i, b)) };
  };
  const O = eyeField(isUser ? 'Jelenlegi PIN' : 'Jelenlegi jelszó', 'current-password');
  const N = eyeField(isUser ? 'Új PIN (6 számjegy)' : 'Új jelszó (min. 8 karakter)', 'new-password');
  const C = eyeField(isUser ? 'Új PIN mégegyszer' : 'Új jelszó mégegyszer', 'new-password');
  const o = O.i, n = N.i, c = C.i;
  const meter = h('div', { class: 'hint', style: { marginBottom: '10px' } }, isUser ? 'A PIN pontosan 6 számjegy.' : 'Legalább 8 karakter; ajánlott kis- és nagybetű, szám és szimbólum keverése.');
  if (!isUser) n.addEventListener('input', () => { const v = n.value; const k = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(v)).length; meter.textContent = !v ? 'Legalább 8 karakter; ajánlott kis- és nagybetű, szám és szimbólum keverése.' : v.length < 8 ? 'Túl rövid (min. 8 karakter).' : (v.length >= 12 && k >= 3) ? 'Erős jelszó.' : k >= 3 ? 'Megfelelő jelszó – a hosszabb még erősebb.' : 'Gyenge – használjon nagybetűt, számot, szimbólumot.'; });
  const err = h('div', { class: 'err' });
  let sh;
  const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    err.textContent = '';
    if (!o.value) { err.textContent = isUser ? 'Adja meg a jelenlegi PIN-t.' : 'Adja meg a jelenlegi jelszót.'; return; }
    if (n.value !== c.value) { err.textContent = 'A két új érték nem egyezik.'; return; }
    save.disabled = true;
    try { await api('/auth/change-password', { method: 'POST', body: { old: o.value, new: n.value } }); try { sessionStorage.removeItem('hhkcar_weakpw'); } catch {} document.querySelector('.weakpw')?.remove(); toast(isUser ? 'A PIN módosítva.' : 'A jelszó módosítva.'); sh.close(); }
    catch (e) { err.textContent = e.message; save.disabled = false; }
  } }, ic('check'), 'Módosítás');
  sh = openSheet(h('div', null, h('h3', null, isUser ? 'PIN módosítása' : 'Jelszó módosítása'),
    O.w, N.w, C.w, meter, err,
    h('div', { class: 'row end', style: { marginTop: '14px' } }, h('button', { class: 'btn', onclick: () => sh.close() }, 'Mégsem'), save)));
  setTimeout(() => o.focus(), 60);
}
function logout() { setSession(null); location.hash = '#/login'; }

function shell() {
  const u = user();
  const links = NAV[u.role].map(([href, icn, label]) => h('a', { href, 'data-h': href }, ic(icn), label));
  const menu = h('div', { class: 'menu glass strong', hidden: true },
    h('div', { style: { padding: '8px 12px 10px', borderBottom: '1px solid var(--edge2)', marginBottom: '6px' } }, h('b', null, u.name || u.login_id), h('div', { class: 'hint' }, u.email || ROLE[u.role])),
    h('button', { onclick: () => { menu.hidden = true; changePasswordDialog(); } }, ic('key'), u.role === 'user' ? 'PIN módosítása' : 'Jelszó módosítása'),
    h('button', { onclick: logout }, ic('logout'), 'Kijelentkezés'));
  const who = h('button', { class: 'who', type: 'button', 'aria-haspopup': 'true', onclick: (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; } },
    h('span', { class: 'av' }, initials(u.name || u.login_id)), h('span', { class: 'tx' }, h('b', null, u.name || u.login_id), h('small', null, ROLE[u.role])));
  document.addEventListener('click', () => (menu.hidden = true));
  const view = h('main', { id: 'view' });
  let weak = false; try { weak = u.role !== 'user' && sessionStorage.getItem('hhkcar_weakpw') === '1'; } catch {}
  const weakBanner = weak ? h('div', { class: 'lockline weakpw', style: { background: 'rgba(212,81,58,.14)', borderColor: 'rgba(212,81,58,.45)', color: 'var(--text)' } }, ic('info'), h('span', { style: { flex: 1 } }, 'Rövid / alapértelmezett jelszóval lépett be. Kérjük, módosítsa a jelszavát.'), h('button', { class: 'btn sm primary', type: 'button', onclick: changePasswordDialog }, ic('key'), 'Jelszó módosítása')) : null;
  const banner = u.role !== 'user' && !mailConfigured ? h('div', { class: 'lockline', style: { background: 'rgba(230,182,80,.14)', borderColor: 'rgba(230,182,80,.4)', color: 'var(--warn)' } }, ic('info'), 'Az e-mail küldés még nincs beállítva (MAIL_WEBHOOK_URL) – a rendszer a leveleket nem tudja kiküldeni, a műveletek így is naplózódnak.') : null;
  app.replaceChildren(h('div', { class: 'shell' },
    h('header', { class: 'topbar glass' }, h('a', { class: 'brand', href: HOME[u.role] }, h('img', { class: 'logo', src: '/assets/nke-logo.png', alt: 'Nemzeti Közszolgálati Egyetem', width: 40, height: 40 }), h('span', { class: 't' }, 'HHKcar')), h('nav', { class: 'nav', 'aria-label': 'Főmenü' }, links), h('div', { class: 'tools' }, h('button', { class: 'iconbtn', type: 'button', title: u.role === 'user' ? 'PIN módosítása' : 'Jelszó módosítása', 'aria-label': u.role === 'user' ? 'PIN módosítása' : 'Jelszó módosítása', onclick: changePasswordDialog }, ic('key')), themeButton(), who)),
    menu, weakBanner, banner, view,
    h('footer', { class: 'hint', style: { textAlign: 'center', marginTop: '28px' } }, `HHKcar v${VERSION} · ${VERSION_DATE} · NKE HHK Katonai Távoktatási és Vizsgaközpont`)));
  return { view, links };
}

let sh = null;
async function render() {
  const s = getSession();
  const route = (location.hash.replace(/^#\/?/, '').split('?')[0]) || '';
  if (!s) { sh = null; app.replaceChildren(loginView(() => { sh = null; location.hash = HOME[user().role]; refreshMe().then(render); })); return; }
  const role = user().role;
  if (route === 'login' || !route) { location.hash = HOME[role]; return; }
  if (!ALLOWED[role].includes(route)) { location.hash = HOME[role]; return; }
  if (!sh || !app.contains(sh.view)) sh = shell();
  sh.links.forEach((a) => a.classList.toggle('on', a.dataset.h === '#/' + route));
  sh.view.replaceChildren(h('div', { class: 'glass empty' }, 'Betöltés…'));
  try {
    const make = await VIEWS[route]();
    let preset = null;
    if (route === 'new') { try { preset = JSON.parse(sessionStorage.getItem('hhkcar.preset') || 'null'); sessionStorage.removeItem('hhkcar.preset'); } catch { /* ignore */ } }
    const el = make(nav, preset);
    sh.view.replaceChildren(el);
    window.scrollTo({ top: 0 });
  } catch (e) { sh.view.replaceChildren(h('div', { class: 'glass empty', style: { color: 'var(--danger)' } }, 'A felület nem tölthető be: ' + e.message)); }
}
async function refreshMe() {
  if (!getSession()) return;
  try { const r = await api('/auth/me'); setSession({ ...getSession(), user: r.user }); mailConfigured = r.mail_configured; } catch { /* a 401-et az api kezeli */ }
}
window.addEventListener('hashchange', render);
window.addEventListener('hhkcar:logout', () => { toast('A munkamenet lejárt, jelentkezzen be újra.', 'warn'); location.hash = '#/login'; });
refreshMe().then(render);
