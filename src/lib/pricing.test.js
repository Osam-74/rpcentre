import { secretTapDetector } from './secretTap.js';
import { describe, it, expect } from 'vitest';
import { printPrice, copyPrice, DEFAULT_RATES } from './pricing.js';
import { summarise } from './summary.js';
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
