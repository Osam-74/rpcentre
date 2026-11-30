// Pure summary calculation, so it can be tested.
// Old records without a payment mode count as cash.
export const payOf = (e) => (e.payment_mode === 'transfer' ? 'transfer' : 'cash');
export const payLabel = (m) => (m === 'transfer' ? 'Transfer' : 'Cash');

export function summarise(entries) {
  const s = {
    print: { jobs: 0, qty: 0, amount: 0 },
    photocopy: { jobs: 0, qty: 0, amount: 0 },
    waste: 0,
    grand: 0,
    cash: 0,
    transfer: 0,
  };
  for (const e of entries) {
    const bucket = e.type === 'print' ? s.print : s.photocopy;
    const amt = Number(e.final_price) || 0;
    bucket.jobs += 1;
    bucket.qty += Number(e.quantity) || 0;
    bucket.amount += amt;
    s.waste += Number(e.waste_sheets) || 0;
    s[payOf(e)] += amt;
  }
  s.grand = s.print.amount + s.photocopy.amount;
  return s;
}

// Who logged what. Entries from before staff names existed are grouped as "Not recorded".
export const byName = (e) => (e.staff_name && String(e.staff_name).trim()) || 'Not recorded';

export function summariseByStaff(entries) {
  const map = new Map();
  for (const e of entries) {
    const k = byName(e);
    const r = map.get(k) || { name: k, jobs: 0, amount: 0 };
    r.jobs += 1;
    r.amount += Number(e.final_price) || 0;
    map.set(k, r);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}
