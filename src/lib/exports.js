import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { toCsv, downloadBlob } from './csv.js';
import { nairaPdf, fmtDateTime, fmtDateShort, rangeLabel } from './format.js';
import { summarise, summariseByStaff, byName, payOf, payLabel, summariseExpenses, paidFromOf, expensesByDate } from './summary.js';
import logoUrl from '../assets/fce-iwo-logo.png';

export const COLLEGE = 'Federal College of Education, Iwo';
export const SECTION = 'Reprography Center';

const NAVY = [13, 27, 110];
const GOLD = [224, 168, 0];

// The school logo is used on PDF exports only (not anywhere in the app screens).
let logoCache = null;
export async function loadLogo() {
  if (logoCache) return logoCache;
  try {
    const blob = await (await fetch(logoUrl)).blob();
    logoCache = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(blob);
    });
  } catch { logoCache = null; } // a missing logo must never block a download
  return logoCache;
}

const typeName = (t) => (t === 'print' ? 'Printing' : 'Photocopy');
const qtyName = (t) => (t === 'print' ? 'Pages' : 'Copies');

function header(doc, title, from, to, logo) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, w, 32, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 32, w, 1.6, 'F');
  let tx = 14;
  if (logo) {
    // white round badge so the grey logo is clear on the navy band
    doc.setFillColor(255, 255, 255);
    doc.circle(24, 15.8, 12.2, 'F');
    doc.addImage(logo, 'PNG', 13.4, 5.2, 21.2, 20.7);
    tx = 40;
  }
  doc.setTextColor(255, 255, 255);
  doc.setFont('times', 'bold');
  doc.setFontSize(16);
  doc.text(COLLEGE, tx, 12);
  doc.setFontSize(12);
  doc.text(SECTION, tx, 19);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${title}  |  ${rangeLabel(from, to)}`, tx, 25.5);
  doc.setTextColor(0, 0, 0);
}

function footer(doc) {
  const n = doc.internal.getNumberOfPages();
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Generated ${fmtDateTime(new Date().toISOString())}`, 14, h - 8);
    doc.text(`Page ${i} of ${n}`, w - 14, h - 8, { align: 'right' });
  }
}

// ---------------------------------------------------------------- full table
// Reports list the OLDEST transaction first (the app screens still show newest first).
// Only the final price is shown, so nothing in a report reveals that an entry was edited or its price changed.
const oldestFirst = (entries) =>
  [...entries].sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || String(a.id).localeCompare(String(b.id)));

export function fullRows(entries) {
  return oldestFirst(entries).map((e) => [
    fmtDateTime(e.created_at),
    typeName(e.type),
    e.quantity,
    Number(e.final_price),
    Number(e.waste_sheets) || 0,
    payLabel(payOf(e)),
    byName(e),
    e.note || '',
  ]);
}

// Expenses get their own table straight after the records, listed by the date they were made.
export function expenseRows(expenses) {
  return expensesByDate(expenses).map((x) => [fmtDateShort(String(x.expense_date)), x.description, payLabel(paidFromOf(x)), x.staff_name || '', Number(x.amount)]);
}
const EXPENSE_HEAD = ['Date', 'Description', 'Paid from', 'Logged by', 'Amount (NGN)'];

export function fullCsv(entries, expenses = []) {
  const head = ['Date and time', 'Type', 'Pages / Copies', 'Price (NGN)', 'Waste (sheets)', 'Payment', 'Logged by', 'Note'];
  const s = summarise(entries);
  const rows = [
    [COLLEGE], [SECTION], [],
    head,
    ...fullRows(entries),
    [],
    ['Total printing', '', s.print.qty, s.print.amount, '', '', '', ''],
    ['Total photocopy', '', s.photocopy.qty, s.photocopy.amount, '', '', '', ''],
    ['Total waste (sheets)', '', '', '', s.waste, '', '', ''],
    ['Total cash', '', '', s.cash, '', 'Cash', '', ''],
    ['Total transfer', '', '', s.transfer, '', 'Transfer', '', ''],
    ['Grand total', '', '', s.grand, '', '', '', ''],
  ];
  if (expenses.length) {
    const x = summariseExpenses(expenses);
    rows.push(
      [], ['EXPENSES'], EXPENSE_HEAD, ...expenseRows(expenses), [],
      ['Total expenses', '', '', '', x.total],
      ['Balance after expenses (grand total minus expenses)', '', '', '', s.grand - x.total],
    );
  }
  return toCsv(rows);
}

export function downloadFullCsv(entries, from, to, expenses = []) {
  downloadBlob(fullCsv(entries, expenses), `reprography_full_${from}_to_${to}.csv`);
}

export async function downloadFullPdf(entries, from, to, expenses = []) {
  const logo = await loadLogo();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const s = summarise(entries);
  autoTable(doc, {
    startY: 40,
    head: [['Date and time', 'Type', 'Pages / Copies', 'Price', 'Waste', 'Payment', 'Logged by', 'Note']],
    body: fullRows(entries).map((r) => [r[0], r[1], r[2], nairaPdf(r[3]), r[4], r[5], r[6], r[7]]),
    foot: [
      ['Printing total', '', s.print.qty, nairaPdf(s.print.amount), '', '', '', ''],
      ['Photocopy total', '', s.photocopy.qty, nairaPdf(s.photocopy.amount), '', '', '', ''],
      ['Waste (sheets)', '', '', '', s.waste, '', '', ''],
      ['Cash total', '', '', nairaPdf(s.cash), '', 'Cash', '', ''],
      ['Transfer total', '', '', nairaPdf(s.transfer), '', 'Transfer', '', ''],
      ['Grand total', '', '', nairaPdf(s.grand), '', '', '', ''],
    ],
    showFoot: 'lastPage',
    styles: { fontSize: 8.5, cellPadding: 2.2 },
    headStyles: { fillColor: NAVY, textColor: 255 },
    footStyles: { fillColor: [232, 236, 255], textColor: NAVY, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [247, 248, 251] },
    margin: { left: 14, right: 14, top: 38 },
    didDrawPage: () => header(doc, 'Full records', from, to, logo),
  });
  if (expenses.length) {
    const x = summariseExpenses(expenses);
    let y = doc.lastAutoTable.finalY + 12;
    if (y > doc.internal.pageSize.getHeight() - 50) { doc.addPage(); y = 44; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...NAVY);
    doc.text('Expenses', 14, y - 3);
    autoTable(doc, {
      startY: y,
      head: [['Date', 'Description', 'Paid from', 'Logged by', 'Amount']],
      body: expenseRows(expenses).map((r) => [r[0], r[1], r[2], r[3], nairaPdf(r[4])]),
      foot: [
        ['Total expenses', '', '', '', nairaPdf(x.total)],
        ['Balance after expenses', '', '', '', nairaPdf(s.grand - x.total)],
      ],
      showFoot: 'lastPage',
      styles: { fontSize: 8.5, cellPadding: 2.2 },
      headStyles: { fillColor: NAVY, textColor: 255 },
      footStyles: { fillColor: [232, 236, 255], textColor: NAVY, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [247, 248, 251] },
      columnStyles: { 4: { halign: 'right' } },
      margin: { left: 14, right: 14, top: 38 },
      didDrawPage: () => header(doc, 'Full records', from, to, logo),
    });
  }
  footer(doc);
  doc.save(`reprography_full_${from}_to_${to}.pdf`);
}

// ------------------------------------------------------------- summary table
function summaryRows(s) {
  return [
    ['Printing', s.print.jobs, s.print.qty, s.print.amount],
    ['Photocopy', s.photocopy.jobs, s.photocopy.qty, s.photocopy.amount],
  ];
}

// Only shown when more than one person logged entries in the period.
function staffCsvRows(entries) {
  const st = summariseByStaff(entries);
  if (st.length < 2) return [];
  return [[], ['Logged by', 'Jobs', '', 'Amount (NGN)'], ...st.map((r) => [r.name, r.jobs, '', r.amount])];
}

export function summaryCsv(entries, from, to, expenses = [], pending = null) {
  const s = summarise(entries);
  const x = summariseExpenses(expenses);
  return toCsv([
    [COLLEGE], [SECTION], [`Summary: ${rangeLabel(from, to)}`], [],
    ['Section', 'Jobs', 'Total pages / copies', 'Total amount (NGN)'],
    ...summaryRows(s),
    [],
    ['Total waste (sheets)', '', s.waste, ''],
    [],
    ['Payment mode', '', '', 'Amount (NGN)'],
    ['Cash', '', '', s.cash],
    ['Transfer', '', '', s.transfer],
    ...staffCsvRows(entries),
    [],
    ['Grand total', s.print.jobs + s.photocopy.jobs, s.print.qty + s.photocopy.qty, s.grand],
    ...(expenses.length ? [['Total expenses', x.count, '', x.total], ['Balance after expenses', '', '', s.grand - x.total]] : []),
    ...(pending ? [[], ['Held for pending jobs (paid in advance and not done yet - not included above)', pending.count, '', pending.total]] : []),
  ]);
}

export function downloadSummaryCsv(entries, from, to, expenses = [], pending = null) {
  downloadBlob(summaryCsv(entries, from, to, expenses, pending), `reprography_summary_${from}_to_${to}.csv`);
}

export async function downloadSummaryPdf(entries, from, to, expenses = [], pending = null) {
  const logo = await loadLogo();
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  header(doc, 'Summary', from, to, logo);
  const s = summarise(entries);
  const x = summariseExpenses(expenses);
  autoTable(doc, {
    startY: 42,
    head: [['Section', 'Jobs', 'Total pages / copies', 'Total amount']],
    body: summaryRows(s).map((r) => [r[0], r[1], r[2], nairaPdf(r[3])]),
    foot: [
      ['Total waste (sheets)', '', s.waste, ''],
      ['Cash', '', '', nairaPdf(s.cash)],
      ['Transfer', '', '', nairaPdf(s.transfer)],
      ...(summariseByStaff(entries).length > 1 ? summariseByStaff(entries).map((r) => [`Logged by ${r.name}`, r.jobs, '', nairaPdf(r.amount)]) : []),
      ['Grand total', s.print.jobs + s.photocopy.jobs, s.print.qty + s.photocopy.qty, nairaPdf(s.grand)],
      ...(expenses.length ? [['Total expenses', x.count, '', nairaPdf(x.total)], ['Balance after expenses', '', '', nairaPdf(s.grand - x.total)]] : []),
      ...(pending ? [['Held for pending jobs (not included above)', pending.count, '', nairaPdf(pending.total)]] : []),
    ],
    showFoot: 'lastPage',
    styles: { fontSize: 11, cellPadding: 4 },
    headStyles: { fillColor: NAVY, textColor: 255 },
    footStyles: { fillColor: [232, 236, 255], textColor: NAVY, fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    margin: { left: 14, right: 14 },
  });
  footer(doc);
  doc.save(`reprography_summary_${from}_to_${to}.pdf`);
}

export { qtyName, typeName };
