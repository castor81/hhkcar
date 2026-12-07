import { loadScript, dayKey, bp, fmtTime, reqType, eqText, contactText, monthLabel, HU_DOW, download, nowBp, dow } from './util.js';
import { STATUS, VERSION } from './config.js';
import { api } from './api.js';

const EXCELJS = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
const PDFMAKE = 'https://cdn.jsdelivr.net/npm/pdfmake@0.2.12/build/pdfmake.min.js';
const PDFFONTS = 'https://cdn.jsdelivr.net/npm/pdfmake@0.2.12/build/vfs_fonts.js';
const z = (n) => String(n).padStart(2, '0');

/* Idő: ugyanazon a napon csak óra:perc, más napon dátummal */
export function tOf(iso, baseDay) {
  if (!iso) return '–';
  if (dayKey(iso) === baseDay) return fmtTime(iso);
  const p = bp(iso);
  return `${z(p.m)}.${z(p.d)}. ${fmtTime(iso)}`;
}
export const napOf = (r) => `${bp(r.use_start).d}.`;

/* Az Excel-minta oszlopai (A–M, Megjegyzés, Telefon) + Állapot */
export const COLS = [
  { h: 'Nap', w: 6, v: (r) => napOf(r) },
  { h: 'Feladat kód', w: 13, v: (r) => r.task_code || '' },
  { h: 'Feladat jellege', w: 18, v: (r) => reqType(r) },
  { h: 'Igénylő / kapcsolattartó', w: 26, v: (r) => contactText(r) },
  { h: 'Szervezeti elem', w: 16, v: (r) => r.org_unit },
  { h: 'Kiállás helye', w: 22, v: (r) => r.pickup_place },
  { h: 'Ideje', w: 9, v: (r) => tOf(r.pickup_at, dayKey(r.use_start)) },
  { h: 'Menetvonal', w: 46, v: (r) => r.route || '' },
  { h: 'Igénybevétel kezdete', w: 12, v: (r) => tOf(r.use_start, dayKey(r.use_start)) },
  { h: 'Igénybevétel vége', w: 12, v: (r) => tOf(r.use_end, dayKey(r.use_start)) },
  { h: 'Szállítandó személyek száma', w: 12, v: (r) => String(r.passengers ?? 0) },
  { h: 'Igényelt gépjármű típusa', w: 22, v: (r) => r.vehicle_type + (eqText(r) ? `\n${eqText(r)}` : '') },
  { h: 'darab', w: 7, v: (r) => String(r.vehicle_count ?? 1) },
  { h: 'Megjegyzés', w: 34, v: (r) => r.note || '' },
  { h: 'Igénylő telefonszáma', w: 18, v: (r) => r.phone || '' },
  { h: 'Állapot', w: 17, v: (r) => STATUS[r.status] || r.status },
];
const fname = (y, m, ext) => { const n = nowBp(); return `HHKcar_gepjarmuigenyek_${y}-${z(m)}_v${VERSION.split('.').slice(0, 2).join('.')}_${n.y}-${z(n.m)}-${z(n.d)}.${ext}`; };
const byDay = (rows) => { const g = new Map(); for (const r of rows) { const k = dayKey(r.use_start); (g.get(k) ?? g.set(k, []).get(k)).push(r); } return [...g.entries()]; };
const dayTitle = (k) => { const [y, m, d] = k.split('-').map(Number); return `${d}. – ${HU_DOW[dow(y, m, d)]}`; };

async function logEvent(action, y, m, rows) {
  try { await api('/audit/event', { method: 'POST', body: { action, summary: `Export: ${monthLabel(y, m)} (${rows} igény)`, rows, period: `${y}-${z(m)}` } }); } catch { /* a naplózás hibája nem akadályozza az exportot */ }
}

export async function exportXlsx(y, m, active, deleted) {
  await loadScript(EXCELJS);
  const EJ = window.ExcelJS;
  const wb = new EJ.Workbook(); wb.creator = 'HHKcar'; wb.created = new Date();
  const OLIVE = 'FF645D45', SAND = 'FFE4DFCA', LINE = 'FFB9B398';
  const border = { top: { style: 'thin', color: { argb: LINE } }, left: { style: 'thin', color: { argb: LINE } }, bottom: { style: 'thin', color: { argb: LINE } }, right: { style: 'thin', color: { argb: LINE } } };
  const sheet = (name, rows, withDay = true) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 2 }], pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: .3, right: .3, top: .5, bottom: .5, header: .2, footer: .2 } } });
    ws.columns = COLS.map((c) => ({ width: c.w }));
    const hr = ws.addRow(COLS.map((c) => c.h));
    hr.height = 34;
    hr.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: OLIVE } }; c.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }; c.border = border; });
    ws.mergeCells(2, 1, 2, COLS.length);
    const t = ws.getCell(2, 1); t.value = monthLabel(y, m); t.font = { bold: true, size: 12, color: { argb: OLIVE } }; t.alignment = { horizontal: 'center', vertical: 'middle' }; t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SAND } };
    ws.getRow(2).height = 22;
    let shade = false;
    for (const [k, list] of byDay(rows)) {
      shade = !shade;
      for (const r of list) {
        const row = ws.addRow(COLS.map((c) => c.v(r)));
        row.eachCell((c, i) => {
          c.alignment = { wrapText: true, vertical: 'top', horizontal: [1, 7, 9, 10, 11, 13].includes(i) ? 'center' : 'left' };
          c.border = border; c.font = { size: 10, bold: i === 1 };
          if (shade && withDay) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6F3E6' } };
        });
        if (r.status === 'deleted') row.font = { size: 10, italic: true, color: { argb: 'FF8F8C7C' } };
      }
      void k;
    }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLS.length } };
    return ws;
  };
  sheet('Gépjárműigények', active);
  if (deleted.length) sheet('Törölt igények', deleted, false);
  const buf = await wb.xlsx.writeBuffer();
  download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fname(y, m, 'xlsx'));
  logEvent('export_xlsx', y, m, active.length);
}

export async function exportPdf(y, m, active, deleted) {
  await loadScript(PDFMAKE); await loadScript(PDFFONTS);
  const widths = [20, 38, 48, 64, 46, 54, 32, '*', 34, 34, 30, 56, 20, 56, 50, 44];
  const head = COLS.map((c) => ({ text: c.h, style: 'th' }));
  const body = [head];
  for (const [k, list] of byDay(active)) {
    body.push([{ text: `${dayTitle(k)}   (${list.length} igény)`, colSpan: COLS.length, style: 'day' }, ...Array(COLS.length - 1).fill({})]);
    for (const r of list) body.push(COLS.map((c, i) => ({ text: c.v(r), style: 'td', bold: i === 0, alignment: [0, 6, 8, 9, 10, 12].includes(i) ? 'center' : 'left' })));
  }
  const table = (b) => ({ table: { headerRows: 1, widths, body: b }, layout: { hLineColor: () => '#b9b398', vLineColor: () => '#b9b398', hLineWidth: () => .4, vLineWidth: () => .4, fillColor: (row) => (row === 0 ? '#645d45' : null), paddingLeft: () => 2.5, paddingRight: () => 2.5, paddingTop: () => 2, paddingBottom: () => 2 } });
  const content = [
    { text: 'Gépjárműigények', style: 'title' },
    { text: `${monthLabel(y, m)} · napi bontás · ${active.length} aktív igény`, style: 'sub', margin: [0, 0, 0, 8] },
    active.length ? table(body) : { text: 'Ebben a hónapban nincs aktív igény.', margin: [0, 10] },
  ];
  if (deleted.length) {
    const db = [head];
    for (const r of deleted) db.push(COLS.map((c) => ({ text: c.v(r), style: 'td', italics: true, color: '#8f8c7c' })));
    content.push({ text: 'Törölt igények', style: 'title', fontSize: 11, margin: [0, 14, 0, 6], pageBreak: 'before' }, table(db));
  }
  const n = nowBp();
  const dd = {
    pageSize: 'A4', pageOrientation: 'landscape', pageMargins: [18, 26, 18, 28],
    defaultStyle: { font: 'Roboto', fontSize: 7 },
    styles: { title: { fontSize: 15, bold: true, color: '#645d45' }, sub: { fontSize: 9, color: '#6b6a5f' }, th: { bold: true, color: '#ffffff', fontSize: 6.5, alignment: 'center' }, td: { fontSize: 7 }, day: { bold: true, fontSize: 8.5, fillColor: '#e4dfca', color: '#262a3d', margin: [0, 1] } },
    footer: (page, pages) => ({ text: `HHKcar v${VERSION} · generálva: ${n.y}. ${z(n.m)}. ${z(n.d)}. ${z(n.h)}:${z(n.mi)} · ${page}/${pages}. oldal`, alignment: 'center', fontSize: 6.5, color: '#6b6a5f', margin: [0, 8, 0, 0] }),
    content,
  };
  await new Promise((res) => { window.pdfMake.createPdf(dd).download(fname(y, m, 'pdf'), res); });
  logEvent('export_pdf', y, m, active.length);
}
