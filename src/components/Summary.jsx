import React, { useState } from 'react';
import { naira, ymd, rangeLabel } from '../lib/format.js';
import { summarise, summariseByStaff } from '../lib/summary.js';
import { downloadFullCsv, downloadFullPdf, downloadSummaryCsv, downloadSummaryPdf } from '../lib/exports.js';
import DateRange from './DateRange.jsx';
import { useEntries } from './Records.jsx';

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
  const { entries, loading } = useEntries(range.from, range.to, refreshKey);
  const s = summarise(entries);
  const none = !entries.length;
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
            <button className="btn-navy flex-1" disabled={none} onClick={() => downloadSummaryCsv(entries, range.from, range.to)}>Excel/CSV</button>
            <button className="btn-navy flex-1" disabled={none} onClick={() => downloadSummaryPdf(entries, range.from, range.to)}>PDF</button>
          </div>
        </div>
        <div>
          <div className="h-serif text-base mb-2">Full table (every entry with prices)</div>
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" disabled={none} onClick={() => downloadFullCsv(entries, range.from, range.to)}>Excel/CSV</button>
            <button className="btn-ghost flex-1" disabled={none} onClick={() => downloadFullPdf(entries, range.from, range.to)}>PDF</button>
          </div>
        </div>
        {none && !loading && <p className="text-xs text-mute">No entries in these dates, so there is nothing to download.</p>}
      </div>
    </div>
  );
}
