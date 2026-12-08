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

// ---- expenses and balance ----------------------------------------------------
// An expense is paid from cash or from transfer money (old/missing value counts as cash).
export const paidFromOf = (x) => (x.paid_from === 'transfer' ? 'transfer' : 'cash');

export function summariseExpenses(rows) {
  const s = { count: 0, total: 0, cash: 0, transfer: 0 };
  for (const x of rows || []) {
    const amt = Number(x.amount) || 0;
    s.count += 1;
    s.total += amt;
    s[paidFromOf(x)] += amt;
  }
  return s;
}

// Turns the server's balance / handover-preview object into plain numbers.
// available = money collected minus expenses, for what has not been handed over yet.
export function balanceOf(b) {
  const n = (k) => Number(b && b[k]) || 0;
  const collected = n('collected_cash') + n('collected_transfer');
  const expenses = n('expense_cash') + n('expense_transfer');
  return {
    collected, expenses, available: collected - expenses,
    cash: n('collected_cash') - n('expense_cash'),
    transfer: n('collected_transfer') - n('expense_transfer'),
    entryCount: n('entry_count'), expenseCount: n('expense_count'),
  };
}

// Expenses in the order they were made (oldest first) for reports.
export const expensesByDate = (rows) =>
  [...(rows || [])].sort((a, b) => String(a.expense_date).localeCompare(String(b.expense_date)) || String(a.created_at).localeCompare(String(b.created_at)));
