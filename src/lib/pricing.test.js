import { secretTapDetector } from './secretTap.js';
import { describe, it, expect } from 'vitest';
import { printPrice, copyPrice, calcPrice, unitsForAmount, DEFAULT_RATES } from './pricing.js';
import { summarise, summariseByStaff, byName } from './summary.js';
import { fullCsv, summaryCsv } from './exports.js';
import { toCsv } from './csv.js';

const R = DEFAULT_RATES;

describe('printing price (2 pages = 150, 1 page = 100)', () => {
  const table = [[1, 100], [2, 150], [3, 250], [4, 300], [5, 400]];
  for (const [pages, price] of table) {
    it(`${pages} page(s) = ${price}`, () => expect(printPrice(pages, R)).toBe(price));
  }
  it('0 and invalid input = 0', () => {
    expect(printPrice(0, R)).toBe(0);
    expect(printPrice('', R)).toBe(0);
    expect(printPrice(-3, R)).toBe(0);
  });
  it('uses the rates given, not hard-coded values', () => {
    expect(printPrice(3, { ...R, print_bundle_price: 200, print_single_price: 120 })).toBe(320);
  });
});

describe('photocopy price (3 copies = 100, 1 copy = 50)', () => {
  const table = [[1, 50], [2, 100], [3, 100], [4, 150], [5, 200], [6, 200], [7, 250]];
  for (const [copies, price] of table) {
    it(`${copies} copy(ies) = ${price}`, () => expect(copyPrice(copies, R)).toBe(price));
  }
  it('uses the rates given, not hard-coded values', () => {
    expect(copyPrice(4, { ...R, copy_bundle_price: 120, copy_single_price: 60 })).toBe(180);
  });
});

describe('summary', () => {
  it('totals each mode separately plus waste and grand total', () => {
    const s = summarise([
      { type: 'print', quantity: 3, final_price: 250, waste_sheets: 1 },
      { type: 'print', quantity: 1, final_price: 80, waste_sheets: 0 },
      { type: 'photocopy', quantity: 7, final_price: 250, waste_sheets: 2 },
    ]);
    expect(s.print).toEqual({ jobs: 2, qty: 4, amount: 330 });
    expect(s.photocopy).toEqual({ jobs: 1, qty: 7, amount: 250 });
    expect(s.waste).toBe(3);
    expect(s.grand).toBe(580);
  });
  it('is zero for no entries', () => {
    const z = summarise([]);
    expect(z.grand).toBe(0);
    expect(z.cash).toBe(0);
    expect(z.transfer).toBe(0);
  });
  it('splits the money by payment mode; missing mode counts as cash; cash + transfer = grand', () => {
    const s = summarise([
      { type: 'print', quantity: 3, final_price: 250, payment_mode: 'cash' },
      { type: 'print', quantity: 2, final_price: 150, payment_mode: 'transfer' },
      { type: 'photocopy', quantity: 7, final_price: 250, payment_mode: 'transfer' },
      { type: 'photocopy', quantity: 3, final_price: 100 },
    ]);
    expect(s.cash).toBe(350);
    expect(s.transfer).toBe(400);
    expect(s.cash + s.transfer).toBe(s.grand);
    expect(s.grand).toBe(750);
  });
});

describe('csv', () => {
  it('escapes commas, quotes and newlines', () => {
    const out = toCsv([['a,b', 'say "hi"', 'x\ny']]);
    expect(out).toContain('"a,b","say ""hi""","x\ny"');
  });
});

describe('secret admin tap (5 taps within 3 seconds)', () => {
  it('fires on the 5th tap inside 3 seconds', () => {
    let n = 0; const tap = secretTapDetector(() => { n++; });
    [0, 400, 800, 1200].forEach((ms) => expect(tap(ms)).toBe(false));
    expect(tap(1600)).toBe(true); expect(n).toBe(1);
  });
  it('does not fire when taps are too slow', () => {
    let n = 0; const tap = secretTapDetector(() => { n++; });
    [0, 1000, 2000, 3000, 4000, 5000, 6000].forEach((ms) => tap(ms));
    expect(n).toBe(0);
  });
  it('resets after firing', () => {
    let n = 0; const tap = secretTapDetector(() => { n++; });
    [0, 100, 200, 300, 400].forEach((ms) => tap(ms)); expect(n).toBe(1);
    [500, 600, 700, 800].forEach((ms) => tap(ms)); expect(n).toBe(1);
    tap(900); expect(n).toBe(2);
  });
});

describe('per-staff summary and export columns', () => {
  const E = (type, quantity, price, staff_name, pay = 'cash') => ({ type, quantity, calculated_price: price, final_price: price, waste_sheets: 0, payment_mode: pay, staff_name, created_at: '2026-11-30T09:00:00Z' });
  const entries = [E('print', 3, 250, 'Ada'), E('photocopy', 3, 100, 'Bola', 'transfer'), E('print', 1, 100, 'Ada'), E('print', 2, 150, null)];

  it('groups by who logged it; old entries are Not recorded; totals still reconcile', () => {
    const rows = summariseByStaff(entries);
    expect(rows.map((r) => [r.name, r.jobs, r.amount])).toEqual([['Ada', 2, 350], ['Not recorded', 1, 150], ['Bola', 1, 100]]);
    expect(rows.reduce((a, r) => a + r.amount, 0)).toBe(summarise(entries).grand);
    expect(byName({ staff_name: '  ' })).toBe('Not recorded');
  });

  it('full CSV: every row has the same number of columns as the header (incl. Logged by)', () => {
    // minimal CSV parser that respects quoted commas
    const parse = (text) => {
      const rows = []; let row = []; let cur = ''; let q = false;
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
        else if (c === '"') q = true;
        else if (c === ',') { row.push(cur); cur = ''; }
        else if (c === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
        else cur += c;
      }
      if (cur || row.length) { row.push(cur); rows.push(row); }
      return rows;
    };
    const rows = parse(fullCsv(entries).replace(/^\uFEFF/, ''));
    const hi = rows.findIndex((r) => r[0] === 'Date and time');
    const head = rows[hi];
    expect(head).toContain('Logged by');
    expect(head).toHaveLength(8);
    rows.slice(hi).filter((r) => r.length > 1 || r[0] !== '').forEach((r) => expect(r).toHaveLength(8));
    expect(rows.slice(hi + 1, hi + 1 + entries.length).map((r) => r[6]).sort()).toEqual(['Ada', 'Ada', 'Bola', 'Not recorded']);
  });

  it('summary CSV shows the staff split only when more than one person logged entries', () => {
    expect(summaryCsv(entries, '2026-11-30', '2026-11-30')).toContain('Logged by');
    expect(summaryCsv([E('print', 3, 250, 'Ada')], '2026-11-30', '2026-11-30')).not.toContain('Logged by');
  });
});

describe('price to pages/copies (reverse calculation)', () => {
  const R = DEFAULT_RATES;
  it.each([[100, 1, 0], [150, 2, 0], [250, 3, 0], [300, 4, 0], [400, 5, 0], [450, 6, 0], [1000, 13, 0]])(
    'printing N%i buys %i pages exactly (left %i)', (amt, qty, left) => {
      const u = unitsForAmount('print', amt, R);
      expect(u.qty).toBe(qty); expect(u.left).toBe(left); expect(printPrice(u.qty, R)).toBe(amt);
    });
  it.each([[200, 2, 50], [350, 4, 50], [500, 6, 50]])('printing N%i buys %i pages with N%i left over', (amt, qty, left) => {
    const u = unitsForAmount('print', amt, R); expect(u.qty).toBe(qty); expect(u.left).toBe(left);
  });
  it('printing under the price of one page buys nothing', () => {
    expect(unitsForAmount('print', 50, R)).toEqual({ qty: 0, cost: 0, left: 50 });
  });
  it.each([[50, 1], [100, 3], [150, 4], [200, 6], [250, 7], [300, 9], [350, 10], [1000, 30]])(
    'photocopy N%i buys %i copies exactly', (amt, qty) => {
      const u = unitsForAmount('photocopy', amt, R);
      expect(u.qty).toBe(qty); expect(u.left).toBe(0); expect(copyPrice(u.qty, R)).toBe(amt);
    });
  it('photocopy under N50 buys nothing', () => { expect(unitsForAmount('photocopy', 30, R).qty).toBe(0); });
  it('empty, zero and junk amounts are safe', () => {
    for (const bad of ['', 0, -5, 'abc', null, undefined]) expect(unitsForAmount('print', bad, R).qty).toBe(0);
  });
  it('is the exact inverse of the price: every N under N3000 gives the most units that fit, for changed rates too', () => {
    const sets = [R, { print_bundle_price: 200, print_single_price: 120, copy_bundle_price: 90, copy_single_price: 40 }];
    for (const r of sets) for (const t of ['print', 'photocopy']) for (let b = 0; b <= 3000; b += 10) {
      const u = unitsForAmount(t, b, r);
      expect(calcPrice(t, u.qty, r)).toBeLessThanOrEqual(b);          // never charges more than was paid
      expect(calcPrice(t, u.qty + 1, r)).toBeGreaterThan(b);         // and one more unit would not fit
      expect(u.left).toBe(b - calcPrice(t, u.qty, r));
    }
  });
});
