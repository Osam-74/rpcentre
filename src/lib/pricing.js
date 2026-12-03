// Pricing rules. Rates always come from settings, never hard-coded.
// price = floor(qty / bundleSize) * bundlePrice + (qty % bundleSize) * singlePrice

export const PRINT_BUNDLE_SIZE = 2;
export const COPY_BUNDLE_SIZE = 3;

function toInt(n) {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v > 0 ? v : 0;
}

export function printPrice(pages, rates) {
  const q = toInt(pages);
  return (
    Math.floor(q / PRINT_BUNDLE_SIZE) * Number(rates.print_bundle_price) +
    (q % PRINT_BUNDLE_SIZE) * Number(rates.print_single_price)
  );
}

export function copyPrice(copies, rates) {
  const q = toInt(copies);
  return (
    Math.floor(q / COPY_BUNDLE_SIZE) * Number(rates.copy_bundle_price) +
    (q % COPY_BUNDLE_SIZE) * Number(rates.copy_single_price)
  );
}

export function calcPrice(type, qty, rates) {
  return type === 'print' ? printPrice(qty, rates) : copyPrice(qty, rates);
}

export const DEFAULT_RATES = {
  print_bundle_price: 150,
  print_single_price: 100,
  copy_bundle_price: 100,
  copy_single_price: 50,
};

// ---------------------------------------------------------------------------
// Reverse calculation: "the customer paid N, how many pages / copies is that?"
// Returns the MOST units that the money can buy. Because a bundle can be cheaper
// per unit, some amounts fall between two prices (e.g. printing N200 buys 2 pages
// = N150 and leaves N50); the leftover is returned so the cashier can see it.
// Works for any rates (they are editable), not just today's numbers.
// ---------------------------------------------------------------------------
export function unitsForAmount(type, amount, rates) {
  const budget = Math.floor(Number(amount));
  if (!Number.isFinite(budget) || budget <= 0) return { qty: 0, cost: 0, left: Math.max(0, budget || 0) };
  const size = type === 'print' ? PRINT_BUNDLE_SIZE : COPY_BUNDLE_SIZE;
  const bundle = Number(type === 'print' ? rates.print_bundle_price : rates.copy_bundle_price);
  const single = Number(type === 'print' ? rates.print_single_price : rates.copy_single_price);
  if (!(bundle > 0) && !(single > 0)) return { qty: 0, cost: 0, left: budget };

  // price(q) never decreases as q grows, so the answer is the largest q with price(q) <= budget.
  // Start from a safe upper bound and search down: bounded by budget / cheapest price per unit.
  const perUnit = Math.min(single > 0 ? single : Infinity, bundle > 0 ? bundle / size : Infinity);
  let hi = Math.min(100000, Math.ceil(budget / perUnit) + size);
  let lo = 0;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (calcPrice(type, mid, rates) <= budget) lo = mid; else hi = mid - 1;
  }
  const cost = calcPrice(type, lo, rates);
  return { qty: lo, cost, left: budget - cost };
}
