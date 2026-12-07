import { h, ic, loadScript, loadCss } from './util.js';
import { openSheet, toast } from './ui.js';

const LEAFLET_JS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
const LEAFLET_CSS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
const BUDAPEST = [47.4979, 19.0402];
const COLORS = { start: '#7fa33a', stop: '#6c87ac', end: '#c8452c' };
const KIND_NAME = { start: 'Indulás', stop: 'Célállomás', end: 'Menet vége' };

async function leaflet() { await Promise.all([loadCss(LEAFLET_CSS), loadScript(LEAFLET_JS)]); return window.L; }

/* Nominatim (1 kérés / ~1.1 s) */
let last = 0, chain = Promise.resolve();
function nominatim(path) {
  const run = async () => {
    const wait = Math.max(0, last + 1100 - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const r = await fetch('https://nominatim.openstreetmap.org' + path + '&format=jsonv2&accept-language=hu', { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('A térképes címkereső nem érhető el.');
    return r.json();
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}
function shortName(j) {
  const a = j.address || {};
  const road = a.road || a.pedestrian || a.footway || a.path || '';
  const num = a.house_number ? ` ${a.house_number}.` : '';
  const place = a.city || a.town || a.village || a.municipality || a.county || '';
  const named = j.name && j.name !== road ? j.name : '';
  const out = [named, road && road + num, place].filter(Boolean).slice(0, 3).join(', ');
  return out || (j.display_name || '').split(',').slice(0, 2).join(',').trim() || `${(+j.lat).toFixed(4)}, ${(+j.lon).toFixed(4)}`;
}
const reverse = async (lat, lng) => { try { return shortName(await nominatim(`/reverse?lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`)); } catch { return `${lat.toFixed(4)}, ${lng.toFixed(4)}`; } };
const search = (q) => nominatim(`/search?q=${encodeURIComponent(q)}&limit=6&addressdetails=1&countrycodes=hu,sk,at,ro,hr,rs,si,ua`);

function flagIcon(L, kind) {
  const c = COLORS[kind];
  return L.divIcon({
    className: 'flagpin', iconSize: [32, 38], iconAnchor: [6, 36],
    html: `<svg viewBox="0 0 32 38"><path d="M6 36V3" stroke="#1d1d1d" stroke-width="2.6" stroke-linecap="round"/><path d="M7 4h20l-5 6.2 5 6.2H7z" fill="${c}" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/><circle cx="6" cy="36" r="2.6" fill="#1d1d1d"/></svg>`,
  });
}
function searchBox(L, map, onPick) {
  const input = h('input', { class: 'input', placeholder: 'Cím vagy helynév keresése…', 'aria-label': 'Cím keresése' });
  const hits = h('div', { class: 'hits glass', hidden: true });
  const go = async () => {
    const q = input.value.trim(); if (!q) return;
    hits.hidden = false; hits.replaceChildren(h('div', { class: 'hint', style: { padding: '8px' } }, 'Keresés…'));
    try {
      const res = await search(q);
      hits.replaceChildren(...(res.length ? res.map((r) => h('button', { type: 'button', onclick: () => { hits.hidden = true; map.flyTo([+r.lat, +r.lon], 16); onPick(+r.lat, +r.lon, shortName(r)); } }, r.display_name)) : [h('div', { class: 'hint', style: { padding: '8px' } }, 'Nincs találat.')]));
    } catch (e) { hits.replaceChildren(h('div', { class: 'err', style: { padding: '8px' } }, e.message)); }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  const loc = h('button', { class: 'iconbtn', type: 'button', title: 'Saját helyzetem', 'aria-label': 'Saját helyzetem', style: { borderRadius: '14px', width: '50px', height: 'auto' }, onclick: () => {
    if (!navigator.geolocation) return toast('A böngésző nem támogatja a helymeghatározást.', 'warn');
    navigator.geolocation.getCurrentPosition((p) => { map.flyTo([p.coords.latitude, p.coords.longitude], 16); }, () => toast('A helyzet nem érhető el.', 'warn'), { timeout: 8000 });
  } }, ic('locate'));
  const wrap = h('div', { class: 'searchbar', style: { position: 'relative' } }, input, h('button', { class: 'btn', type: 'button', onclick: go }, ic('search'), 'Keresés'), loc, hits);
  return wrap;
}
function baseMap(L, el, center = BUDAPEST, zoom = 11) {
  const map = L.map(el, { zoomControl: true }).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  setTimeout(() => map.invalidateSize(), 120);
  return map;
}

/* ---- egy hely kiválasztása (kiállás helye) ---- */
export async function pickPlace(title = 'Hely kiválasztása a térképen') {
  const L = await leaflet();
  return new Promise((resolve) => {
    let chosen = null, marker = null, sh;
    const mapEl = h('div', { class: 'map' });
    const nameIn = h('input', { class: 'input', placeholder: 'A térképen kattintva válasszon helyet…', 'aria-label': 'Kiválasztott hely neve' });
    const ok = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: () => { chosen.name = nameIn.value.trim() || chosen.name; resolve(chosen); done = true; sh.close(); } }, ic('check'), 'Hely kiválasztása');
    let done = false;
    const place = (lat, lng, name) => {
      chosen = { lat, lng, name: name || `${lat.toFixed(4)}, ${lng.toFixed(4)}` };
      if (marker) marker.setLatLng([lat, lng]); else marker = L.marker([lat, lng], { icon: flagIcon(L, 'start') }).addTo(map);
      nameIn.value = chosen.name; ok.disabled = false;
    };
    const body = h('div', null, h('h3', null, title));
    const content = h('div');
    body.append(content);
    sh = openSheet(body, { cls: 'wide' });
    sh.onclose = () => { if (!done) resolve(null); map.remove(); };
    const map = baseMap(L, mapEl);
    map.on('click', async (e) => { place(e.latlng.lat, e.latlng.lng, 'Cím lekérdezése…'); const n = await reverse(e.latlng.lat, e.latlng.lng); place(e.latlng.lat, e.latlng.lng, n); });
    content.append(searchBox(L, map, place), mapEl, h('div', { class: 'field', style: { marginTop: '12px' } }, h('label', null, 'Kiválasztott hely (szerkeszthető)'), nameIn),
      h('div', { class: 'row end', style: { marginTop: '14px' } }, h('button', { class: 'btn', type: 'button', onclick: () => sh.close() }, 'Mégsem'), ok));
  });
}

/* ---- menetvonal (zászlós jelölés) ---- */
export async function pickRoute(initial = []) {
  const L = await leaflet();
  return new Promise((resolve) => {
    let pts = initial.map((p) => ({ ...p })), mode = pts.length ? 'stop' : 'start', done = false, sh;
    const mapEl = h('div', { class: 'map' });
    const list = h('div', { class: 'ptlist' });
    const modes = h('div', { class: 'pills', style: { marginBottom: '10px' } });
    const markers = [];
    let line = null, map;
    const ordered = () => [...pts.filter((p) => p.kind === 'start'), ...pts.filter((p) => p.kind === 'stop'), ...pts.filter((p) => p.kind === 'end')];
    const routeText = () => ordered().map((p) => p.name).filter(Boolean).join(' - ');
    const drawModes = () => modes.replaceChildren(...['start', 'stop', 'end'].map((k) => h('button', { type: 'button', class: 'pill' + (mode === k ? ' on' : ''), onclick: () => { mode = k; drawModes(); } },
      h('span', { class: 'em' }, '🚩'), KIND_NAME[k])));
    const refresh = () => {
      pts = ordered();
      markers.splice(0).forEach((m) => m.remove());
      pts.forEach((p) => markers.push(L.marker([p.lat, p.lng], { icon: flagIcon(L, p.kind), title: p.name }).addTo(map)));
      line?.remove();
      if (pts.length > 1) line = L.polyline(pts.map((p) => [p.lat, p.lng]), { color: '#d9a62a', weight: 4, opacity: .9, dashArray: '8 8' }).addTo(map);
      list.replaceChildren(...(pts.length ? pts.map((p, i) => h('div', { class: 'pt' },
        h('span', { class: 'ic', style: { background: COLORS[p.kind] + '33', color: COLORS[p.kind] } }, '🚩'),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'hint', style: { fontSize: '.68rem' } }, KIND_NAME[p.kind]),
          h('input', { value: p.name, 'aria-label': 'Pont neve', oninput: (e) => { p.name = e.target.value; txt.textContent = routeText() || '—'; } })),
        p.kind === 'stop' ? h('button', { type: 'button', title: 'Feljebb', onclick: () => move(p, -1) }, '↑') : null,
        p.kind === 'stop' ? h('button', { type: 'button', title: 'Lejjebb', onclick: () => move(p, 1) }, '↓') : null,
        h('button', { type: 'button', title: 'Törlés', onclick: () => { pts = pts.filter((x) => x !== p); refresh(); } }, ic('x')))) : [h('div', { class: 'hint', style: { padding: '10px' } }, 'Válassza ki fent a zászló típusát, majd kattintson a térképre.')]));
      txt.textContent = routeText() || '—';
    };
    const move = (p, d) => {
      const stops = pts.filter((x) => x.kind === 'stop'); const i = stops.indexOf(p); const j = i + d;
      if (j < 0 || j >= stops.length) return;
      [stops[i], stops[j]] = [stops[j], stops[i]];
      pts = [...pts.filter((x) => x.kind === 'start'), ...stops, ...pts.filter((x) => x.kind === 'end')]; refresh();
    };
    const txt = h('div', { style: { fontWeight: 700 } }, '—');
    const addPoint = async (lat, lng, name) => {
      const kind = mode;
      if (kind === 'start' || kind === 'end') pts = pts.filter((p) => p.kind !== kind);
      const pt = { kind, name: name || 'Cím lekérdezése…', lat, lng };
      pts.push(pt); refresh();
      if (!name) { pt.name = await reverse(lat, lng); refresh(); }
      if (kind === 'start') { mode = 'stop'; drawModes(); }
    };
    const body = h('div', null, h('h3', null, 'Menetvonal kijelölése a térképen'),
      h('p', { class: 'hint', style: { marginTop: '-6px' } }, 'Jelölje ki a menet kezdetét, a célállomásokat és a menet végét zászlókkal – a menetvonal mezőt automatikusan kitöltjük.'));
    sh = openSheet(body, { cls: 'xl' });
    sh.onclose = () => { if (!done) resolve(null); map.remove(); };
    map = baseMap(L, mapEl);
    map.on('click', (e) => addPoint(e.latlng.lat, e.latlng.lng));
    drawModes();
    body.append(modes, searchBox(L, map, (lat, lng, n) => addPoint(lat, lng, n)),
      h('div', { class: 'mapwrap' }, mapEl, list),
      h('div', { class: 'glass pad', style: { marginTop: '12px', padding: '12px 16px' } }, h('div', { class: 'lbl' }, 'Menetvonal'), txt),
      h('div', { class: 'row end', style: { marginTop: '14px' } },
        h('button', { class: 'btn danger', type: 'button', onclick: () => { pts = []; refresh(); mode = 'start'; drawModes(); } }, ic('trash'), 'Összes törlése'),
        h('button', { class: 'btn', type: 'button', onclick: () => sh.close() }, 'Mégsem'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => { done = true; resolve({ text: routeText(), points: ordered() }); sh.close(); } }, ic('check'), 'Menetvonal átvétele')));
    refresh();
    if (pts.length) map.fitBounds(pts.map((p) => [p.lat, p.lng]), { padding: [40, 40], maxZoom: 14 });
  });
}
