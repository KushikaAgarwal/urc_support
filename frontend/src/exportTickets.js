import * as XLSX from 'xlsx';

// Exports exactly the tickets passed in (what is on screen) to an .xlsx file in the browser.
const pad = n => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const clean = s => String(s).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '');
// Excel has no time zones: write the date exactly as the person sees it on screen (their local time) as an Excel serial number
const DATE_COLS = ['Created', 'Last update', 'Resolved'];
const toSerial = v => {
  if (!v) return null;
  const d = new Date(v);
  return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - Date.UTC(1899, 11, 30)) / 864e5;
};
const DATE_FMT = 'dd-mmm-yyyy hh:mm';

export function buildWorkbook(rows, { sheet = 'Tickets', status = {}, idle = () => false } = {}) {
  const hasContact = rows.some(t => t.customer_name || t.customer_phone);
  const hasResolved = rows.some(t => t.resolved_at);
  const data = rows.map(t => {
    const r = { Ticket: `TKT-${t.id}`, Subject: t.subject || '' };
    if (hasContact) { r['Customer name'] = t.customer_name || ''; r['Customer phone'] = t.customer_phone || ''; }
    r['Customer email'] = t.customer_email || '';
    r['URC code'] = t.urc_code || '';
    r.Owner = t.owner || '';
    r.Status = status[t.status] || t.status;
    r['No update in 24h'] = idle(t) ? 'Yes' : 'No';
    r.Created = toSerial(t.created_at);
    r['Last update'] = toSerial(t.last_activity_at);
    if (hasResolved) r.Resolved = toSerial(t.resolved_at);
    return r;
  });
  const ws = XLSX.utils.json_to_sheet(data);
  const heads = data.length ? Object.keys(data[0]) : [];
  for (const c of Object.keys(ws)) {                                  // show those numbers as real dates: 22-Dec-2026 18:53
    if (c[0] === '!') continue;
    if (DATE_COLS.includes(heads[XLSX.utils.decode_cell(c).c]) && ws[c].t === 'n') ws[c].z = DATE_FMT;
  }
  ws['!cols'] = heads.map(h => ({ wch: DATE_COLS.includes(h) ? DATE_FMT.length + 2 : Math.min(60, Math.max(h.length, ...data.map(r => String(r[h] ?? '').length)) + 2) }));
  if (ws['!ref']) ws['!autofilter'] = { ref: ws['!ref'] };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, String(sheet).replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31) || 'Tickets');
  return wb;
}

export function exportTickets(rows, { file = 'Tickets', ...opts } = {}) {
  XLSX.writeFile(buildWorkbook(rows, opts), `${clean(file)}_${stamp()}.xlsx`, { cellDates: true });
}