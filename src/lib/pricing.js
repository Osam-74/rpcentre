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
