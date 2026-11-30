// Pure summary calculation, so it can be tested.
export function summarise(entries) {
  const s = {
    print: { jobs: 0, qty: 0, amount: 0 },
    photocopy: { jobs: 0, qty: 0, amount: 0 },
    waste: 0,
    grand: 0,
  };
  for (const e of entries) {
    const bucket = e.type === 'print' ? s.print : s.photocopy;
    bucket.jobs += 1;
    bucket.qty += Number(e.quantity) || 0;
    bucket.amount += Number(e.final_price) || 0;
    s.waste += Number(e.waste_sheets) || 0;
  }
  s.grand = s.print.amount + s.photocopy.amount;
  return s;
}
