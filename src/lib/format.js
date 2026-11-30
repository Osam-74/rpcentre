export function naira(n) {
  const v = Math.round(Number(n) || 0);
  return '\u20A6' + v.toLocaleString('en-NG');
}

// Plain ASCII money for PDF (jsPDF standard fonts have no naira glyph).
export function nairaPdf(n) {
  const v = Math.round(Number(n) || 0);
  return 'NGN ' + v.toLocaleString('en-NG');
}

export function pad(n) { return String(n).padStart(2, '0'); }

// Local (Africa/Lagos on the device) date as YYYY-MM-DD
export function ymd(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function startOfDayISO(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
}

export function endOfDayISO(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
}

export function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' });
}

export function fmtDateTime(iso) {
  return new Date(iso).toLocaleString('en-NG', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtDateLong(d = new Date()) {
  return d.toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function fmtDateShort(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function rangeLabel(from, to) {
  return from === to ? fmtDateShort(from) : `${fmtDateShort(from)} to ${fmtDateShort(to)}`;
}
