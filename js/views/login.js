import { h, ic } from '../util.js';
import { api, setSession } from '../api.js';
import { themeButton } from '../ui.js';

export function loginView(onDone) {
  const id = h('input', { class: 'input', type: 'text', inputmode: 'email', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', placeholder: 'nev@domain.hu', 'aria-label': 'E-mail cím', autofocus: true });
  const err = h('div', { class: 'err', role: 'alert' });
  const digits = Array.from({ length: 6 }, (_, i) => h('input', { class: 'input', type: 'password', inputmode: 'numeric', maxlength: 1, autocomplete: 'off', 'aria-label': `PIN ${i + 1}. számjegy`, pattern: '[0-9]*' }));
  const pinBox = h('div', { class: 'pin' }, digits);
  const pw = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: 'Jelszó', 'aria-label': 'Jelszó' });
  const eye = h('button', { class: 'eye', type: 'button', 'aria-label': 'Jelszó megjelenítése', onclick: () => { const s = pw.type === 'password'; pw.type = s ? 'text' : 'password'; eye.replaceChildren(ic(s ? 'eyeOff' : 'eye')); } }, ic('eye'));
  const pwField = h('div', { class: 'field', hidden: true }, h('label', null, 'Jelszó'), h('div', { class: 'inwrap' }, ic('lock'), pw, eye));
  const pinField = h('div', { class: 'field' }, h('label', null, 'Hatjegyű PIN-kód'), pinBox);
  const btn = h('button', { class: 'btn primary lg block', type: 'submit' }, 'Belépés', ic('chevR'));

  const staff = () => id.value.trim() !== '' && !id.value.includes('@');
  const sync = () => { const s = staff(); pwField.hidden = !s; pinField.hidden = s; };
  id.addEventListener('input', sync);

  digits.forEach((d, i) => {
    d.addEventListener('input', () => {
      d.value = d.value.replace(/\D/g, '').slice(-1);
      if (d.value && i < 5) digits[i + 1].focus();
      if (d.value && i === 5 && digits.every((x) => x.value)) form.requestSubmit();
    });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !d.value && i > 0) { digits[i - 1].focus(); digits[i - 1].value = ''; }
      if (e.key === 'ArrowLeft' && i > 0) digits[i - 1].focus();
      if (e.key === 'ArrowRight' && i < 5) digits[i + 1].focus();
    });
    d.addEventListener('focus', () => d.select());
    d.addEventListener('paste', (e) => {
      const t = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
      if (!t) return; e.preventDefault();
      t.split('').forEach((c, k) => (digits[k].value = c)); digits[Math.min(t.length, 5)].focus();
    });
  });

  const form = h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    const loginId = id.value.trim();
    const secret = staff() ? pw.value : digits.map((d) => d.value).join('');
    if (!loginId) { err.textContent = 'Adja meg az e-mail címét.'; id.focus(); return; }
    if (!staff() && !/^\d{6}$/.test(secret)) { err.textContent = 'A PIN-kód pontosan 6 számjegy.'; digits[0].focus(); return; }
    if (staff() && !secret) { err.textContent = 'Adja meg a jelszót.'; pw.focus(); return; }
    btn.disabled = true; btn.firstChild.textContent = 'Belépés…';
    try {
      const r = await api('/auth/login', { method: 'POST', body: { id: loginId, secret }, auth: false });
      try { if (r.user.role !== 'user' && secret.length < 12) sessionStorage.setItem('hhkcar_weakpw', '1'); else sessionStorage.removeItem('hhkcar_weakpw'); } catch {}
      setSession({ token: r.token, user: r.user });
      onDone();
    } catch (ex) {
      err.textContent = ex.message; btn.disabled = false; btn.firstChild.textContent = 'Belépés';
      if (!staff()) { digits.forEach((d) => (d.value = '')); digits[0].focus(); } else pw.select();
    }
  } },
  h('div', { class: 'field' }, h('label', null, 'E-mail cím'), h('div', { class: 'inwrap' }, ic('mail'), id)),
  pinField, pwField, err, h('div', { style: { height: '8px' } }), btn,
  h('div', { class: 'sep' }, 'hozzáférés'),
  h('p', { class: 'hint', style: { textAlign: 'center', margin: 0 } }, 'A belépési adatokat a rendszergazda e-mailben küldi ki. Master és diszpécser az azonosítóját („master”, „diszpecser”) írja a mezőbe – ekkor jelszót kér a rendszer.'));

  return h('div', { class: 'login-wrap' },
    h('div', { class: 'login glass' },
      h('span', { class: 'notch tl' }), h('span', { class: 'notch br' }),
      h('div', { class: 'top-tools' }, themeButton()),
      h('div', { style: { display: 'grid', placeItems: 'center' } }, h('img', { class: 'logo-big', src: '/assets/nke-logo.png', alt: 'Nemzeti Közszolgálati Egyetem', width: 104, height: 104 })),
      h('h1', null, 'HHK', h('em', null, 'car')),
      h('div', { class: 'sub' }, 'Gépjárműigénylő és diszpécser rendszer'),
      form));
}
