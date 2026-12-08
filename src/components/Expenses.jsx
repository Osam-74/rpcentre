import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { fmtDateShort, naira, rangeLabel, ymd } from '../lib/format.js';
import { paidFromOf, payLabel, summariseExpenses } from '../lib/summary.js';
import { useSession } from '../lib/session.jsx';
import { useToast } from './Toast.jsx';
import DateRange from './DateRange.jsx';
import PaySelect from './PaySelect.jsx';

// Expenses between two days (YYYY-MM-DD), by the day each expense was made.
export function useExpenses(from, to, refreshKey = 0) {
  const { token, lock } = useSession();
  const toast = useToast();
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try { setExpenses((await api.listExpenses(token, from, to)) || []); }
    catch (e) {
      if (e.code === 'SESSION_EXPIRED') lock();
      // Database not updated yet (new functions missing): keep the app usable without expenses.
      else if (!/function|schema cache|does not exist/i.test(e.message || '')) toast(e.message, 'err');
      setExpenses([]);
    } finally { setLoading(false); }
  }, [token, from, to, lock, toast]);
  useEffect(() => { load(); }, [load, refreshKey]);
  return { expenses, loading, reload: load };
}

export default function Expenses({ refreshKey, onChanged }) {
  const { token } = useSession();
  const toast = useToast();
  const today = ymd();
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [paidFrom, setPaidFrom] = useState('cash');
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState({ from: today, to: today });
  const [confirmId, setConfirmId] = useState(null);
  const { expenses, loading, reload } = useExpenses(range.from, range.to, refreshKey);
  const sum = summariseExpenses(expenses);

  const save = async (e) => {
    e.preventDefault();
    const amt = Math.floor(Number(amount)) || 0;
    if (amt < 1) { toast('Enter the amount spent.', 'err'); return; }
    if (!desc.trim()) { toast('Say what the money was spent on.', 'err'); return; }
    setBusy(true);
    try {
      await api.addExpense(token, { amount: amt, description: desc, paid_from: paidFrom, date });
      toast(`Expense saved: ${naira(amt)} (${payLabel(paidFrom)}). It is taken off the available balance.`);
      setAmount(''); setDesc('');
      reload(); onChanged?.();
    } catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };

  const del = async (x) => {
    try { await api.deleteExpense(token, x.id); toast('Expense deleted.'); setConfirmId(null); reload(); onChanged?.(); }
    catch (err) { toast(err.message, 'err'); }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={save} className="card p-5 space-y-5">
        <div>
          <label className="label" htmlFor="exp-amount">Amount spent (₦)</label>
          <input id="exp-amount" className="field !text-3xl !py-4 text-center" inputMode="numeric" value={amount} placeholder="0"
            onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 8))} />
        </div>
        <div>
          <label className="label" htmlFor="exp-desc">What was it for?</label>
          <input id="exp-desc" className="field !text-base" value={desc} maxLength={200} placeholder="e.g. Toner, A4 paper, transport"
            onChange={(e) => setDesc(e.target.value)} />
        </div>
        <PaySelect label="Paid from" value={paidFrom} onChange={setPaidFrom} />
        <div>
          <label className="label" htmlFor="exp-date">Date of expense</label>
          <input id="exp-date" type="date" className="field !text-base" value={date} max={today}
            onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
        <button className="btn-gold w-full !py-4 text-lg" disabled={busy || !(Number(amount) > 0) || !desc.trim()}>
          {busy ? 'Saving...' : 'Save expense'}
        </button>
        <p className="text-xs text-mute -mt-2">Expenses are taken off the available balance and listed in the reports under the date they were made.</p>
      </form>

      <DateRange {...range} onChange={setRange} />

      <div className="card overflow-hidden">
        <div className="px-4 py-3">
          <div className="h-serif text-lg">Expenses</div>
          <div className="text-xs text-mute">
            {rangeLabel(range.from, range.to)}: {sum.count} expense(s), <b className="text-navy-900">{naira(sum.total)}</b>
            <span className="block mt-0.5">From cash {naira(sum.cash)} &middot; From transfer {naira(sum.transfer)}</span>
          </div>
        </div>
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full min-w-[620px]">
            <thead><tr><th>Date</th><th>Description</th><th>Paid from</th><th>By</th><th>Amount</th><th /></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={6} className="text-center text-mute py-8">Loading...</td></tr>}
              {!loading && expenses.length === 0 && <tr><td colSpan={6} className="text-center text-mute py-8">No expenses for these dates.</td></tr>}
              {expenses.map((x) => (
                <tr key={x.id}>
                  <td className="whitespace-nowrap font-semibold">{fmtDateShort(String(x.expense_date))}</td>
                  <td className="max-w-[240px] break-words">{x.description}</td>
                  <td>
                    <span className={`rounded-full text-xs font-bold px-2 py-0.5 ${paidFromOf(x) === 'transfer' ? 'bg-navy-100 text-navy-800' : 'bg-emerald-50 text-emerald-700'}`}>{payLabel(paidFromOf(x))}</span>
                  </td>
                  <td className="whitespace-nowrap">{x.staff_name || <span className="text-mute">-</span>}</td>
                  <td className="font-extrabold text-navy-900 whitespace-nowrap">{naira(x.amount)}</td>
                  <td className="whitespace-nowrap">
                    {x.handover_id ? <span className="text-[11px] font-bold text-mute">Handed over</span>
                      : confirmId === x.id ? (
                        <div className="flex gap-1.5">
                          <button className="btn-danger btn-sm" onClick={() => del(x)}>Delete</button>
                          <button className="btn-ghost btn-sm" onClick={() => setConfirmId(null)}>Keep</button>
                        </div>
                      ) : <button className="btn-sm btn rounded-lg bg-red-50 text-red-700 border border-red-200" onClick={() => setConfirmId(x.id)}>Delete</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="sm:hidden border-t border-navy-800/10">
          {loading && <p className="text-center text-mute py-8 text-sm">Loading...</p>}
          {!loading && expenses.length === 0 && <p className="text-center text-mute py-8 text-sm">No expenses for these dates.</p>}
          <ul className="divide-y divide-navy-800/10">
            {expenses.map((x) => (
              <li key={x.id} className="px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-ink break-words">{x.description}</div>
                    <div className="text-xs text-mute mt-0.5">{fmtDateShort(String(x.expense_date))}{x.staff_name ? ` · ${x.staff_name}` : ''}</div>
                  </div>
                  <div className="text-lg font-extrabold text-navy-900 shrink-0">{naira(x.amount)}</div>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <span className={`rounded-full text-xs font-bold px-2 py-0.5 ${paidFromOf(x) === 'transfer' ? 'bg-navy-100 text-navy-800' : 'bg-emerald-50 text-emerald-700'}`}>{payLabel(paidFromOf(x))}</span>
                  {x.handover_id ? <span className="text-[11px] font-bold text-mute">Handed over</span>
                    : confirmId === x.id ? (
                      <>
                        <button className="btn-danger btn-sm" onClick={() => del(x)}>Delete</button>
                        <button className="btn-ghost btn-sm" onClick={() => setConfirmId(null)}>Keep</button>
                      </>
                    ) : <button className="btn-sm btn rounded-lg bg-red-50 text-red-700 border border-red-200" onClick={() => setConfirmId(x.id)}>Delete</button>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
