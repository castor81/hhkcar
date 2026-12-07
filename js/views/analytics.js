import { h, ic, loadScript, bp, dayKey, monthKey, dow, HU_DOW_S, HU_MONTHS, reqType, nowBp } from '../util.js';
import { api } from '../api.js';
import { STATUS, TASK_TYPES, VEHICLES } from '../config.js';
import { toast } from '../ui.js';

const CHARTJS = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js';
/* validált kategorikus sorrend (zöld, kék, arany, rozsda, semleges) – a márkaszínekből */
const CAT = { light: ['#5f7a1f', '#3f73b5', '#b5850f', '#b83a22', '#6b6f80'], dark: ['#8aa63c', '#6a92cc', '#c99420', '#d9584a', '#8c91a6'] };
const TYPE_SLOT = { 'személyszállítás': 1, 'teherszállítás': 2, 'veszélyes anyag szállítás': 3, 'FE anyagszállítás': 0, 'egyéb': 4 };
const STATUS_COL = { submitted: 2, confirm_pending: 1, confirmed: 0, delete_requested: 3, deleted: 3 };
const z = (n) => String(n).padStart(2, '0');

const isDark = () => document.documentElement.dataset.theme === 'dark';
const pal = () => (isDark() ? CAT.dark : CAT.light);
const ink = () => (isDark() ? { t: '#f2efe2', t2: '#aaa690', grid: 'rgba(255,255,255,.09)', axis: 'rgba(255,255,255,.22)', ring: '#1a1d2b' } : { t: '#262a3d', t2: '#625f52', grid: 'rgba(38,42,61,.1)', axis: 'rgba(38,42,61,.28)', ring: '#f1eddf' });
const hoursOf = (r) => Math.max(0, (new Date(r.use_end) - new Date(r.use_start)) / 36e5);

function weekStart(key) { const [y, m, d] = key.split('-').map(Number); const w = (dow(y, m, d) + 6) % 7; const t = new Date(Date.UTC(y, m - 1, d - w)); return `${t.getUTCFullYear()}-${z(t.getUTCMonth() + 1)}-${z(t.getUTCDate())}`; }
const bucketKey = (iso, g) => (g === 'month' ? monthKey(iso) : g === 'week' ? weekStart(dayKey(iso)) : dayKey(iso));
function bucketLabel(k, g) { if (g === 'month') { const [y, m] = k.split('-'); return `${y}. ${HU_MONTHS[+m - 1].slice(0, 3)}.`; } const [, m, d] = k.split('-'); return `${m}.${d}.`; }
function nextKey(k, g) { const [y, m, d] = k.split('-').map(Number); const t = g === 'month' ? new Date(Date.UTC(y, m, 1)) : new Date(Date.UTC(y, m - 1, d + (g === 'week' ? 7 : 1))); return g === 'month' ? `${t.getUTCFullYear()}-${z(t.getUTCMonth() + 1)}` : `${t.getUTCFullYear()}-${z(t.getUTCMonth() + 1)}-${z(t.getUTCDate())}`; }

export function analyticsView() {
  const root = h('div', { class: 'view' });
  let raw = [], meta = null, charts = [];
  const F = { from: '', to: '', types: new Set(), vehicles: new Set(), org: '', requester: '', withDeleted: false, gran: 'week' };
  const out = h('div');
  const tip = h('div', { class: 'tt', hidden: true }); document.body.append(tip);
  const showTip = (e, html) => { tip.innerHTML = html; tip.hidden = false; tip.style.left = Math.min(innerWidth - 270, e.clientX + 14) + 'px'; tip.style.top = e.clientY + 14 + 'px'; };
  const hideTip = () => (tip.hidden = true);

  const filtered = () => raw.filter((r) => {
    if (!F.withDeleted && r.status === 'deleted') return false;
    const d = dayKey(r.use_start);
    if (F.from && d < F.from) return false; if (F.to && d > F.to) return false;
    if (F.types.size && !F.types.has(r.task_type)) return false;
    if (F.vehicles.size && !F.vehicles.has(r.vehicle_type)) return false;
    if (F.org && r.org_unit !== F.org) return false;
    if (F.requester && !`${r.contact_name} ${r.contact_email}`.toLowerCase().includes(F.requester.toLowerCase())) return false;
    return true;
  });
  const countBy = (rows, f) => { const m = new Map(); for (const r of rows) { const k = f(r); m.set(k, (m.get(k) || 0) + 1); } return m; };

  /* ---------- Chart.js segédek ---------- */
  const valueLabels = { id: 'valueLabels', afterDatasetsDraw(c, _a, o) { if (!o.on) return; const { ctx } = c; ctx.save(); ctx.font = '600 11px Montserrat,sans-serif'; ctx.fillStyle = ink().t; ctx.textBaseline = 'middle';
    c.getDatasetMeta(0).data.forEach((bar, i) => { const v = c.data.datasets[0].data[i]; if (c.options.indexAxis === 'y') { ctx.textAlign = 'left'; ctx.fillText(v, bar.x + 6, bar.y); } else { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(v, bar.x, bar.y - 3); } }); ctx.restore(); } };
  const baseOpts = (horizontal = false, extra = {}) => {
    const k = ink();
    return { responsive: true, maintainAspectRatio: false, indexAxis: horizontal ? 'y' : 'x', animation: { duration: 450 }, layout: { padding: { right: horizontal ? 28 : 0, top: horizontal ? 0 : 14 } },
      plugins: { legend: { display: false }, valueLabels: { on: true }, tooltip: { backgroundColor: 'rgba(20,22,34,.94)', titleColor: '#f4f1e4', bodyColor: '#f4f1e4', borderColor: 'rgba(255,255,255,.18)', borderWidth: 1, padding: 10, cornerRadius: 10 } },
      scales: { [horizontal ? 'y' : 'x']: { grid: { display: false }, border: { color: k.axis }, ticks: { color: k.t2, font: { size: 11 }, maxRotation: 0, autoSkip: true } },
        [horizontal ? 'x' : 'y']: { beginAtZero: true, grid: { color: k.grid }, border: { display: false }, ticks: { color: k.t2, precision: 0, font: { size: 11 } } } }, ...extra };
  };
  const mk = (canvas, cfg) => { charts.push(new window.Chart(canvas, { plugins: [valueLabels], ...cfg })); };
  const card = (title, cap, content, cls = '') => h('div', { class: 'chart glass ' + cls }, h('h3', null, title), h('div', { class: 'cap' }, cap), content);
  const cv = () => { const c = h('canvas'); return [c, h('div', { class: 'cv' }, c)]; };

  /* ---------- rajzolás ---------- */
  function draw() {
    charts.forEach((c) => c.destroy()); charts = [];
    const rows = filtered(), P = pal();
    const n = rows.length, pax = rows.reduce((a, r) => a + (r.passengers || 0), 0), vh = rows.reduce((a, r) => a + hoursOf(r) * (r.vehicle_count || 1), 0);
    const avgDur = n ? rows.reduce((a, r) => a + hoursOf(r), 0) / n : 0;
    const lead = rows.map((r) => (new Date(r.use_start) - new Date(r.created_at)) / 864e5).filter((x) => x >= 0);
    const avgLead = lead.length ? lead.reduce((a, b) => a + b, 0) / lead.length : 0;
    const allF = raw.filter((r) => { const d = dayKey(r.use_start); return (!F.from || d >= F.from) && (!F.to || d <= F.to); });
    const delN = allF.filter((r) => r.status === 'deleted').length, confN = allF.filter((r) => r.status === 'confirmed').length;
    const resp = allF.filter((r) => r.responded_at && r.confirm_requested_at).map((r) => (new Date(r.responded_at) - new Date(r.confirm_requested_at)) / 36e5);
    const avgResp = resp.length ? resp.reduce((a, b) => a + b, 0) / resp.length : null;
    const kpi = (l, v, s) => h('div', { class: 'kpi glass' }, h('span', null, l), h('b', null, v), h('small', null, s || ' '));
    const fmt1 = (x) => (Math.round(x * 10) / 10).toLocaleString('hu-HU');

    out.replaceChildren(
      h('div', { class: 'kpis' },
        kpi('Igények', n.toLocaleString('hu-HU'), F.withDeleted ? 'törölttel együtt' : 'aktív (nem törölt)'),
        kpi('Szállított személyek', pax.toLocaleString('hu-HU'), 'összesen'),
        kpi('Gépjárműóra', fmt1(vh), 'igénybevétel × darab'),
        kpi('Átl. igénybevétel', `${fmt1(avgDur)} ó`, 'igényenként'),
        kpi('Átl. előrejelzés', `${fmt1(avgLead)} nap`, 'rögzítés → igénybevétel'),
        kpi('Megerősítési arány', allF.length ? `${Math.round((confN / allF.length) * 100)}%` : '–', `${confN} / ${allF.length}`),
        kpi('Törlési arány', allF.length ? `${Math.round((delN / allF.length) * 100)}%` : '–', `${delN} törölt`),
        kpi('Átl. válaszidő', avgResp == null ? '–' : `${fmt1(avgResp)} ó`, 'megerősítés kérése → válasz')),
      h('div', { class: 'charts' }));
    const grid = out.querySelector('.charts');
    if (!n) { grid.append(h('div', { class: 'glass empty chart w12' }, 'A szűrési feltételeknek nem felel meg igény.')); return; }

    /* 1 – igények időben */
    let g = F.gran; const keys = rows.map((r) => bucketKey(r.use_start, g)).sort();
    let span = 0; { let k = keys[0]; while (k <= keys[keys.length - 1] && span < 500) { k = nextKey(k, g); span++; } }
    if (span > 120 && g === 'day') g = 'week';
    const buckets = []; { const ks = rows.map((r) => bucketKey(r.use_start, g)).sort(); let k = ks[0]; while (k <= ks[ks.length - 1] && buckets.length < 400) { buckets.push(k); k = nextKey(k, g); } }
    const cnt = Object.fromEntries(buckets.map((k) => [k, 0])), paxB = { ...cnt }, hrsB = { ...cnt };
    for (const r of rows) { const k = bucketKey(r.use_start, g); cnt[k]++; paxB[k] += r.passengers || 0; hrsB[k] += hoursOf(r) * (r.vehicle_count || 1); }
    const gl = { day: 'napi', week: 'heti', month: 'havi' }[g];
    { const [c, box] = cv(); grid.append(card(`Igények alakulása (${gl} bontás)`, 'Igénybevétel kezdete szerint', box, 'w12'));
      mk(c, { type: 'bar', data: { labels: buckets.map((k) => bucketLabel(k, g)), datasets: [{ label: 'Igények', data: buckets.map((k) => cnt[k]), backgroundColor: P[1], borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 26, borderSkipped: 'bottom' }] }, options: baseOpts(false, { plugins: { ...baseOpts().plugins, valueLabels: { on: buckets.length <= 31 } } }) }); }

    /* 2 – feladat jellege (színe az entitást követi) */
    { const m = countBy(rows, (r) => r.task_type); const ks = TASK_TYPES.filter((t) => m.has(t)); const [c, box] = cv();
      grid.append(card('Feladat jellege', 'Igények száma', box)); mk(c, { type: 'bar', data: { labels: ks, datasets: [{ data: ks.map((k) => m.get(k)), backgroundColor: ks.map((k) => P[TYPE_SLOT[k]]), borderRadius: 4, maxBarThickness: 24 }] }, options: baseOpts(true) }); }

    /* 3 – gépjármű */
    { const m = countBy(rows, (r) => r.vehicle_type); const ks = VEHICLES.map((v) => v.id).filter((t) => m.has(t)); const [c, box] = cv();
      grid.append(card('Igényelt gépjárműtípus', 'Igények száma', box)); mk(c, { type: 'bar', data: { labels: ks, datasets: [{ data: ks.map((k) => m.get(k)), backgroundColor: P[1], borderRadius: 4, maxBarThickness: 24 }] }, options: baseOpts(true) }); }

    /* 4 – szervezeti elem (top 10) */
    { const m = [...countBy(rows, (r) => r.org_unit.trim() || '–')].sort((a, b) => b[1] - a[1]); const top = m.slice(0, 10); const rest = m.slice(10).reduce((a, x) => a + x[1], 0); if (rest) top.push([`Egyéb (${m.length - 10} szervezet)`, rest]);
      const [c, box] = cv(); grid.append(card('Szervezeti elemek', 'Top 10 igénylő szervezet', box)); mk(c, { type: 'bar', data: { labels: top.map((x) => x[0]), datasets: [{ data: top.map((x) => x[1]), backgroundColor: top.map((x, i) => (i === 10 ? P[4] : P[1])), borderRadius: 4, maxBarThickness: 22 }] }, options: baseOpts(true) }); }

    /* 5 – állapotok (fix státuszszínek, a törölt csak ha be van kapcsolva) */
    { const src = F.withDeleted ? rows : allF; const m = countBy(src, (r) => r.status); const ks = Object.keys(STATUS).filter((s) => m.has(s)); const [c, box] = cv();
      grid.append(card('Igények állapota', 'Az időszak összes igénye (törölttel)', box)); mk(c, { type: 'bar', data: { labels: ks.map((k) => STATUS[k]), datasets: [{ data: ks.map((k) => m.get(k)), backgroundColor: ks.map((k) => P[STATUS_COL[k]]), borderRadius: 4, maxBarThickness: 24 }] }, options: baseOpts(true) }); }

    /* 6 – személyek és járműóra (külön tengelyek helyett két grafikon) */
    { const [c, box] = cv(); grid.append(card('Szállított személyek', `${gl} összeg`, box));
      mk(c, { type: 'line', data: { labels: buckets.map((k) => bucketLabel(k, g)), datasets: [{ data: buckets.map((k) => paxB[k]), borderColor: P[1], backgroundColor: P[1], borderWidth: 2, pointRadius: buckets.length > 40 ? 0 : 3, pointBackgroundColor: P[1], pointBorderColor: ink().ring, pointBorderWidth: 2, tension: .25 }] }, options: baseOpts(false, { plugins: { ...baseOpts().plugins, valueLabels: { on: false } } }) }); }
    { const [c, box] = cv(); grid.append(card('Gépjárműóra', `${gl} összeg (igénybevételi idő × darab)`, box));
      mk(c, { type: 'line', data: { labels: buckets.map((k) => bucketLabel(k, g)), datasets: [{ data: buckets.map((k) => Math.round(hrsB[k] * 10) / 10), borderColor: P[2], backgroundColor: P[2], borderWidth: 2, pointRadius: buckets.length > 40 ? 0 : 3, pointBackgroundColor: P[2], pointBorderColor: ink().ring, pointBorderWidth: 2, tension: .25 }] }, options: baseOpts(false, { plugins: { ...baseOpts().plugins, valueLabels: { on: false } } }) }); }

    /* 7 – előrejelzés (rögzítés → igénybevétel) */
    { const bins = [['0–1 nap', 0, 2], ['2–3 nap', 2, 4], ['4–7 nap', 4, 8], ['8–14 nap', 8, 15], ['15–30 nap', 15, 31], ['30+ nap', 31, 1e9]];
      const vals = bins.map(([, a, b]) => rows.filter((r) => { const d = (new Date(r.use_start) - new Date(r.created_at)) / 864e5; return d >= a && d < b; }).length);
      const [c, box] = cv(); grid.append(card('Mennyivel előre jelzik az igényt?', 'Rögzítés és igénybevétel kezdete között eltelt idő', box));
      mk(c, { type: 'bar', data: { labels: bins.map((b) => b[0]), datasets: [{ data: vals, backgroundColor: P[2], borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 34, borderSkipped: 'bottom' }] }, options: baseOpts(false) }); }

    /* 8 – hőtérkép: hét napja × kezdési óra (egy árnyalat, világos→sötét) */
    { const cells = Array.from({ length: 7 }, () => Array(24).fill(0)); for (const r of rows) { const p = bp(r.use_start); cells[(dow(p.y, p.m, p.d) + 6) % 7][p.h]++; }
      const max = Math.max(1, ...cells.flat()); const [br, bg, bb] = isDark() ? [106, 146, 204] : [63, 115, 181];
      const heat = h('div', { class: 'heat', role: 'img', 'aria-label': 'Hőtérkép a hét napja és a kezdési óra szerint' }, h('div'), ...Array.from({ length: 24 }, (_, i) => h('div', { style: { textAlign: 'center' } }, i % 3 === 0 ? String(i) : '')));
      ['H', 'K', 'Sze', 'Cs', 'P', 'Szo', 'V'].forEach((dn, di) => { heat.append(h('div', { style: { alignSelf: 'center' } }, dn)); cells[di].forEach((v, hr) => { const a = v ? 0.18 + 0.82 * (v / max) : 0.05;
        heat.append(h('div', { class: 'c', style: { background: `rgba(${br},${bg},${bb},${a})`, color: a > .6 ? '#fff' : 'inherit' }, onmousemove: (e) => showTip(e, `<b>${['hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat', 'vasárnap'][di]} ${z(hr)}:00</b><br>${v} igény`), onmouseleave: hideTip }, v || '')); }); });
      grid.append(card('Mikor indulnak a járművek?', 'Igénybevétel kezdete: a hét napja × óra (budapesti idő)', heat, 'w12')); }

    /* 9 – top igénylők + táblázatos nézet */
    { const m = [...countBy(rows, (r) => `${r.contact_name}|${r.contact_email}`)].sort((a, b) => b[1] - a[1]).slice(0, 10);
      const t = h('table', { class: 'kv' }, h('tbody', null, m.map(([k, v]) => { const [nm, em] = k.split('|'); return h('tr', null, h('th', { style: { width: 'auto', color: 'var(--text)' } }, nm, h('div', { class: 'hint' }, em)), h('td', { style: { textAlign: 'right', width: '70px' } }, v)); })));
      grid.append(card('Legtöbb igényt leadók', 'Top 10 igénylő', t));
      const tbl = (title, pairs) => h('div', { style: { minWidth: '220px', flex: 1 } }, h('div', { class: 'lbl', style: { margin: '6px 0' } }, title), h('table', { class: 'kv' }, h('tbody', null, pairs.map(([k, v]) => h('tr', null, h('th', { style: { width: 'auto', color: 'var(--text)' } }, k), h('td', { style: { textAlign: 'right' } }, v))))));
      grid.append(card('Adatok táblázatos nézetben', 'Az ábrák számszerű megfelelői', h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '24px' } },
        tbl('Feladat jellege', [...countBy(rows, reqType)].sort((a, b) => b[1] - a[1])), tbl('Gépjármű', [...countBy(rows, (r) => r.vehicle_type)].sort((a, b) => b[1] - a[1])), tbl('Állapot', [...countBy(allF, (r) => STATUS[r.status])].sort((a, b) => b[1] - a[1]))))); }
  }

  /* ---------- szűrők ---------- */
  const multi = (set, opts, onchange) => { const box = h('div', { class: 'multi' }); const dr = () => box.replaceChildren(...opts.map((o) => h('button', { type: 'button', class: 'pill' + (set.has(o) ? ' on' : ''), onclick: () => { set.has(o) ? set.delete(o) : set.add(o); dr(); onchange(); } }, o))); dr(); return box; };
  const dateIn = (k) => h('input', { class: 'input', type: 'date', onchange: (e) => { F[k] = e.target.value; draw(); } });
  const preset = (label, f) => h('button', { class: 'btn sm', type: 'button', onclick: () => { const r = f(); F.from = r[0]; F.to = r[1]; fromIn.value = F.from; toIn.value = F.to; draw(); } }, label);
  const fromIn = dateIn('from'), toIn = dateIn('to');
  const orgSel = h('select', { class: 'input', onchange: (e) => { F.org = e.target.value; draw(); } }, h('option', { value: '' }, 'Minden szervezet'));
  const reqIn = h('input', { class: 'input', placeholder: 'Név vagy e-mail', oninput: (e) => { F.requester = e.target.value.trim(); clearTimeout(reqIn._t); reqIn._t = setTimeout(draw, 250); } });
  const ymd = (y, m, d) => `${y}-${z(m)}-${z(d)}`;
  const n0 = nowBp();
  const filters = h('div', { class: 'filters glass' },
    h('div', { class: 'field' }, h('label', null, 'Időszak (igénybevétel kezdete)'), h('div', { class: 'row', style: { gap: '8px' } }, fromIn, toIn),
      h('div', { class: 'row', style: { marginTop: '6px', gap: '6px' } },
        preset('Ez a hónap', () => [ymd(n0.y, n0.m, 1), ymd(n0.y, n0.m, new Date(Date.UTC(n0.y, n0.m, 0)).getUTCDate())]),
        preset('Elmúlt 90 nap', () => { const t = new Date(Date.now() - 90 * 864e5).toISOString(); return [dayKey(t), dayKey(new Date().toISOString())]; }),
        preset('Idén', () => [ymd(n0.y, 1, 1), ymd(n0.y, 12, 31)]), preset('Összes', () => ['', '']))),
    h('div', { class: 'field' }, h('label', null, 'Feladat jellege'), multi(F.types, TASK_TYPES, draw)),
    h('div', { class: 'field' }, h('label', null, 'Gépjármű'), multi(F.vehicles, VEHICLES.map((v) => v.id), draw)),
    h('div', { class: 'field' }, h('label', null, 'Szervezeti elem'), orgSel, h('label', { class: 'lbl', style: { marginTop: '8px' } }, 'Igénylő'), reqIn),
    h('div', { class: 'field' }, h('label', null, 'Időbeli bontás'), h('div', { class: 'pills' }, [['day', 'Napi'], ['week', 'Heti'], ['month', 'Havi']].map(([k, t]) => h('button', { type: 'button', class: 'pill' + (F.gran === k ? ' on' : ''), onclick: (e) => { F.gran = k; e.target.parentNode.querySelectorAll('.pill').forEach((p) => p.classList.remove('on')); e.target.classList.add('on'); draw(); } }, t))),
      h('label', { class: 'check', style: { marginTop: '12px' } }, h('input', { type: 'checkbox', onchange: (e) => { F.withDeleted = e.target.checked; draw(); } }), 'Törölt igények is')));

  async function load() {
    try {
      await loadScript(CHARTJS);
      const r = await api('/analytics'); raw = r.requests; meta = r;
      [...new Set(raw.map((x) => x.org_unit.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'hu')).forEach((o) => orgSel.append(h('option', { value: o }, o)));
      draw();
    } catch (e) { out.replaceChildren(h('div', { class: 'glass empty', style: { color: 'var(--danger)' } }, e.message)); toast(e.message, 'err'); }
  }
  const onTheme = () => { if (raw.length && root.isConnected) draw(); };
  window.addEventListener('hhkcar:theme', onTheme);
  const obs = new MutationObserver(() => { if (!root.isConnected) { charts.forEach((c) => c.destroy()); tip.remove(); window.removeEventListener('hhkcar:theme', onTheme); obs.disconnect(); } });
  setTimeout(() => obs.observe(document.body, { childList: true, subtree: true }), 500);

  root.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Analitika'), h('p', null, 'Átfogó dashboard a gépjárműigényekről – szűrhető időszak, feladat, jármű, szervezet és igénylő szerint.')),
    h('button', { class: 'iconbtn', 'aria-label': 'Frissítés', onclick: load }, ic('refresh'))), filters, out);
  out.append(h('div', { class: 'glass empty' }, 'Adatok betöltése…'));
  load();
  return root;
}
