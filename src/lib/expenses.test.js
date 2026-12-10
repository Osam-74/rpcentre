import { describe, it, expect } from 'vitest';
import { summariseExpenses, balanceOf, expensesByDate } from './summary.js';
import { fullCsv, summaryCsv } from './exports.js';

const entry = (type, qty, price, mode = 'cash') => ({
  id: String(Math.random()), type, quantity: qty, calculated_price: price, final_price: price, waste_sheets: 0,
  payment_mode: mode, created_at: '2026-12-02T10:00:00Z', staff_name: 'Peter', note: '',
});
const exp = (amount, description, date, from = 'cash') => ({ amount, description, expense_date: date, paid_from: from, created_at: `${date}T09:00:00Z`, staff_name: 'Peter' });

describe('expense totals and balance', () => {
  it('splits expenses by where they were paid from', () => {
    const s = summariseExpenses([exp(500, 'Toner', '2026-12-02'), exp(200, 'Tape', '2026-12-03', 'transfer')]);
    expect(s).toEqual({ count: 2, total: 700, cash: 500, transfer: 200 });
  });
  it('balance = collected minus expenses, per cash and transfer', () => {
    const b = balanceOf({ collected_cash: '1000', collected_transfer: '300', expense_cash: '400', expense_transfer: '50', entry_count: 7, expense_count: 2 });
    expect(b).toMatchObject({ collected: 1300, expenses: 450, available: 850, cash: 600, transfer: 250, entryCount: 7, expenseCount: 2 });
  });
  it('can go negative when more was spent than collected, and handles an empty answer', () => {
    expect(balanceOf({ collected_cash: 100, expense_cash: 250 }).available).toBe(-150);
    expect(balanceOf(null).available).toBe(0);
  });
  it('lists expenses oldest day first for reports', () => {
    const r = expensesByDate([exp(1, 'b', '2026-12-05'), exp(1, 'a', '2026-12-01')]);
    expect(r.map((x) => x.description)).toEqual(['a', 'b']);
  });
});

describe('reports carry the expenses in their own table after the records', () => {
  const entries = [entry('print', 3, 250), entry('photocopy', 3, 100, 'transfer')];
  const expenses = [exp(120, 'Stapler pins', '2026-12-04'), exp(500, 'Toner', '2026-12-02')];

  it('full CSV: records, then EXPENSES by date, total and balance after expenses', () => {
    const csv = fullCsv(entries, expenses);
    const iRecords = csv.indexOf('Grand total');
    const iExp = csv.indexOf('EXPENSES');
    expect(iExp).toBeGreaterThan(iRecords);
    expect(csv.indexOf('Toner')).toBeLessThan(csv.indexOf('Stapler pins')); // 2 Dec before 4 Dec
    expect(csv).toMatch(/Total expenses,,,,620/);
    expect(csv).toContain('minus expenses),,,,-270');   // 350 collected - 620 spent
  });
  it('full CSV has no expenses section when there are none', () => {
    expect(fullCsv(entries, [])).not.toContain('EXPENSES');
    expect(fullCsv(entries)).not.toContain('EXPENSES');
  });
  it('summary CSV shows total expenses and the balance', () => {
    const csv = summaryCsv(entries, '2026-12-01', '2026-12-05', expenses);
    expect(csv).toContain('Total expenses,2,,620');
    expect(csv).toContain('Balance after expenses,,,-270');
  });
});

describe('report row order and edit markers', () => {
  const at = (iso, note, extra = {}) => ({ ...entry('print', 1, 100), created_at: iso, note, ...extra });
  // newest first, like the app screens
  const entries = [
    at('2026-12-04T10:00:00Z', 'NEWEST'),
    at('2026-12-03T10:00:00Z', 'MIDDLE', { edited: true, adjusted: true, calculated_price: 150, final_price: 100 }),
    at('2026-12-02T10:00:00Z', 'OLDEST'),
  ];
  it('lists the oldest transaction first in the full report', () => {
    const csv = fullCsv(entries);
    expect(csv.indexOf('OLDEST')).toBeLessThan(csv.indexOf('MIDDLE'));
    expect(csv.indexOf('MIDDLE')).toBeLessThan(csv.indexOf('NEWEST'));
  });
  it('does not change the totals', () => {
    expect(fullCsv(entries)).toContain('Grand total,,,300,');
  });
  it('shows nothing that reveals an edit (no Edited text, no calculated-price column)', () => {
    const csv = fullCsv(entries);
    expect(csv).not.toMatch(/edited/i);
    expect(csv).not.toMatch(/calculated/i);
    expect(csv).not.toContain('150');
  });
});

describe('summary report shows money held for pending jobs', () => {
  const entries = [entry('print', 3, 250)];
  it('adds a clearly separate line when jobs are pending', () => {
    const csv = summaryCsv(entries, '2026-12-01', '2026-12-05', [], { count: 2, total: 1500 });
    expect(csv).toContain('Held for pending jobs (paid in advance and not done yet - not included above),2,,1500');
  });
  it('adds nothing when none are pending', () => {
    expect(summaryCsv(entries, '2026-12-01', '2026-12-05', [], null)).not.toContain('pending');
  });
});
