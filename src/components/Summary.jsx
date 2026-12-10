import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { naira, ymd, rangeLabel, fmtDateShort } from '../lib/format.js';
import { summarise, summariseByStaff, summariseExpenses } from '../lib/summary.js';
import { useSession } from '../lib/session.jsx';
import { downloadFullCsv, downloadFullPdf, downloadSummaryCsv, downloadSummaryPdf } from '../lib/exports.js';
import DateRange from './DateRange.jsx';
import { useEntries } from './Records.jsx';
import { useExpenses } from './Expenses.jsx';

function Block({ title, jobs, qtyLabel, qty, amount }) {
  return (
    <div className="card p-5">
      <div className="h-serif text-lg mb-3">{title}</div>
      <div className="grid grid-cols-3 gap-3 text-center">
        <div><div className="text-2xl font-black text-navy-900">{jobs}</div><div className="text-[11px] font-bold uppercase tracking-wider text-mute">Jobs</div></div>
        <div><div className="text-2xl font-black text-navy-900">{qty}</div><div className="text-[11px] font-bold uppercase tracking-wider text-mute">{qtyLabel}</div></div>
        <div><div className="text-2xl font-black text-navy-900">{naira(amount)}</div><div className="text-[11px] font-bold uppercase tracking-wider text-mute">Amount</div></div>
      </div>
    </div>
  );
}

export default function Summary({ refreshKey }) {
  const today = ymd();
  const [range, setRange] = useState({ from: today, to: today });
  const { token } = useSession();
  const { entries, loading } = useEntries(range.from, range.to, refreshKey);
  const { expenses } = useExpenses(range.from, range.to, refreshKey);
  const [handovers, setHandovers] = useState([]);
  const [held, setHeld] = useState(null);
  useEffect(() => { api.pendingSummary(token).then(setHeld).catch(() => setHeld(null)); }, [token, refreshKey]);
  const heldTotal = held ? Number(held.held_cash) + Number(held.held_transfer) : 0;
  const pending = held && Number(held.count) > 0 ? { count: Number(held.count), total: heldTotal } : null;
  useEffect(() => { api.listHandovers(token, 10).then((r) => setHandovers(r || [])).catch(() => setHandovers([])); }, [token, refreshKey]);
  const s = summarise(entries);
  const x = summariseExpenses(expenses);
  const none = !entries.length && !expenses.length;
  const staffRows = summariseByStaff(entries);

  return (
    <div className="space-y-4">
      <DateRange {...range} onChange={setRange} />
      <div className="text-sm font-bold text-mute px-1">{rangeLabel(range.from, range.to)}{loading ? ' (loading...)' : ''}</div>

      <Block title="Printing" jobs={s.print.jobs} qtyLabel="Pages" qty={s.print.qty} amount={s.print.amount} />
      <Block title="Photocopy" jobs={s.photocopy.jobs} qtyLabel="Copies" qty={s.photocopy.qty} amount={s.photocopy.amount} />

      <div className="card p-5">
        <div className="h-serif text-lg mb-3">Payment mode</div>
        <div className="grid grid-cols-2 gap-3 text-center">
          <div className="rounded-xl bg-emerald-50 py-3"><div className="text-2xl font-black text-emerald-800">{naira(s.cash)}</div><div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Cash</div></div>
          <div className="rounded-xl bg-navy-100 py-3"><div className="text-2xl font-black text-navy-900">{naira(s.transfer)}</div><div className="text-[11px] font-bold uppercase tracking-wider text-navy-800">Transfer</div></div>
        </div>
      </div>

      <div className="card p-5">
        <div className="h-serif text-lg mb-3">Expenses and balance</div>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-mute">Collected (grand total)</span><b>{naira(s.grand)}</b></div>
          <div className="flex justify-between"><span className="text-mute">Expenses ({x.count})</span><b>-{naira(x.total)}</b></div>
          <div className="flex justify-between border-t border-navy-800/10 pt-2"><span className="font-bold text-navy-900">Balance after expenses</span><b className="text-lg text-navy-900">{naira(s.grand - x.total)}</b></div>
        </div>
      </div>

      {pending && (
        <div className="card p-5 border-gold-600/40 bg-gold-100/60">
          <div className="h-serif text-lg mb-1">Held for pending jobs</div>
          <div className="text-2xl font-black text-navy-900">{naira(pending.total)}</div>
          <p className="text-xs text-mute mt-1">{pending.count} job(s) paid in advance, not done yet. This money is not included in the totals above and joins them when each job is marked done.</p>
        </div>
      )}

      {staffRows.length > 1 && (
        <div className="card p-5">
          <div className="h-serif text-lg mb-3">By staff</div>
          <ul className="divide-y divide-navy-800/10">
            {staffRows.map((r) => (
              <li key={r.name} className="flex items-center justify-between py-2 text-sm">
                <span className="font-bold">{r.name}</span>
                <span className="text-mute">{r.jobs} {r.jobs === 1 ? 'job' : 'jobs'} <b className="text-navy-900 ml-2">{naira(r.amount)}</b></span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card p-5 flex items-center justify-between">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-mute">Total waste</div>
          <div className="text-2xl font-black text-navy-900">{s.waste} <span className="text-base font-bold text-mute">sheets</span></div>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-bold uppercase tracking-wider text-mute">Grand total</div>
          <div className="font-serif text-3xl font-black text-gold-600">{naira(s.grand)}</div>
        </div>
      </div>

      <div className="card p-5 space-y-4">
        <div>
          <div className="h-serif text-base mb-2">Summary table</div>
          <div className="flex gap-2">
            <button className="btn-navy flex-1" disabled={none} onClick={() => downloadSummaryCsv(entries, range.from, range.to, expenses, pending)}>Excel/CSV</button>
            <button className="btn-navy flex-1" disabled={none} onClick={() => downloadSummaryPdf(entries, range.from, range.to, expenses, pending)}>PDF</button>
          </div>
        </div>
        <div>
          <div className="h-serif text-base mb-2">Full table (every entry with prices)</div>
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" disabled={none} onClick={() => downloadFullCsv(entries, range.from, range.to, expenses)}>Excel/CSV</button>
            <button className="btn-ghost flex-1" disabled={none} onClick={() => downloadFullPdf(entries, range.from, range.to, expenses)}>PDF</button>
          </div>
        </div>
        {none && !loading && <p className="text-xs text-mute">No entries or expenses in these dates, so there is nothing to download.</p>}
        <p className="text-xs text-mute">Expenses come in their own table after the records, listed by the date they were made.</p>
      </div>

      {handovers.length > 0 && (
        <div className="card p-5">
          <div className="h-serif text-lg mb-3">Recent handovers</div>
          <ul className="divide-y divide-navy-800/10">
            {handovers.map((h) => (
              <li key={h.id} className="py-2.5 text-sm flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-bold">{rangeLabel(String(h.from_date), String(h.to_date))}</div>
                  <div className="text-xs text-mute">By {h.staff_name || 'unknown'} &middot; {fmtDateShort(String(h.created_at).slice(0, 10))}{h.note ? ` · ${h.note}` : ''}</div>
                </div>
                <b className="text-navy-900 whitespace-nowrap">{naira(h.amount)}</b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
