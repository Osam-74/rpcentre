import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { endOfDayISO, fmtDateShort, naira, rangeLabel, ymd } from '../lib/format.js';
import { balanceOf } from '../lib/summary.js';
import { useSession } from '../lib/session.jsx';
import { useToast } from './Toast.jsx';
import { addDays } from './DateRange.jsx';

function Row({ label, value, strong, minus }) {
  return (
    <div className="flex items-center justify-between py-1.5 text-sm">
      <span className={strong ? 'font-bold text-navy-900' : 'text-mute'}>{label}</span>
      <span className={strong ? 'text-xl font-black text-navy-900' : 'font-bold text-ink'}>{minus ? '-' : ''}{naira(value)}</span>
    </div>
  );
}

// Hand over the money of some days: everything not yet handed over in that range is cleared
// from the available balance (records and reports still show it).
function HandoverModal({ since, onClose, onDone }) {
  const { token } = useSession();
  const toast = useToast();
  const today = ymd();
  const first = since || today;
  const [range, setRange] = useState({ from: first, to: today });
  const [note, setNote] = useState('');
  const [prev, setPrev] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setPrev(null);
    api.handoverPreview(token, range.from, range.to).then((r) => alive && setPrev(r)).catch(() => alive && setPrev({}));
    return () => { alive = false; };
  }, [token, range.from, range.to]);

  const b = balanceOf(prev);
  const empty = prev && b.entryCount + b.expenseCount === 0;
  const chip = (label, a, z) => (
    <button type="button" onClick={() => setRange({ from: a, to: z })}
      className={`btn-sm rounded-full border font-bold ${range.from === a && range.to === z ? 'bg-navy-800 text-white border-navy-800' : 'bg-white text-navy-800 border-navy-800/20'}`}>{label}</button>
  );

  const confirm = async () => {
    setBusy(true);
    try {
      const h = await api.createHandover(token, range.from, range.to, note);
      toast(`Handed over ${naira(h.amount)} for ${rangeLabel(range.from, range.to)}. Balance cleared.`);
      onDone();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[9000] bg-navy-950/60 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="card p-5 w-full max-w-md pop max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <h2 className="h-serif text-xl mb-1">Hand over funds</h2>
        <p className="text-xs text-mute mb-4">Choose the days you are handing over. Their balance is cleared so it no longer shows as available.</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {chip('Everything so far', first, today)}
          {chip('Today only', today, today)}
          {first < today && chip('Up to yesterday', first, addDays(today, -1) < first ? first : addDays(today, -1))}
        </div>
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div><label className="label" htmlFor="ho-from">From</label>
            <input id="ho-from" type="date" className="field !text-base" value={range.from} max={range.to}
              onChange={(e) => e.target.value && setRange({ from: e.target.value, to: e.target.value > range.to ? e.target.value : range.to })} /></div>
          <div><label className="label" htmlFor="ho-to">To</label>
            <input id="ho-to" type="date" className="field !text-base" value={range.to} min={range.from} max={today}
              onChange={(e) => e.target.value && setRange({ from: e.target.value < range.from ? e.target.value : range.from, to: e.target.value })} /></div>
        </div>

        <div className="rounded-2xl bg-navy-50 border border-navy-800/10 px-4 py-2 mb-3" aria-live="polite">
          {!prev ? <p className="py-3 text-sm text-mute">Checking...</p> : (
            <>
              <Row label={`Collected (${b.entryCount} entries)`} value={b.collected} />
              <Row label={`Expenses (${b.expenseCount})`} value={b.expenses} minus />
              <div className="border-t border-navy-800/10 mt-1 pt-1"><Row strong label="To hand over" value={b.available} /></div>
              <p className="text-xs text-mute pb-1">Cash {naira(b.cash)} &middot; Transfer {naira(b.transfer)}</p>
            </>
          )}
        </div>
        {empty && <p className="text-sm font-semibold text-red-600 mb-3">Nothing left to hand over in these days.</p>}

        <label className="label" htmlFor="ho-note">Note <span className="normal-case font-medium">optional</span></label>
        <input id="ho-note" className="field !text-base mb-3" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Handed to the Bursar, week 3" />
        <p className="text-xs text-mute mb-4">These entries and expenses will be marked as handed over and can no longer be edited or deleted. Reports and downloads still list them. Only the admin can undo a handover.</p>
        <div className="flex gap-3">
          <button className="btn-ghost flex-1" onClick={onClose}>Cancel</button>
          <button className="btn-gold flex-1" onClick={confirm} disabled={busy || !prev || empty}>{busy ? 'Saving...' : 'Hand over'}</button>
        </div>
      </div>
    </div>
  );
}

export default function BalanceCard({ refreshKey, onChanged }) {
  const { token } = useSession();
  const [bal, setBal] = useState(null);
  const [held, setHeld] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    api.balance(token).then(setBal).catch(() => setBal(null));
    api.pendingSummary(token).then(setHeld).catch(() => setHeld(null));
  }, [token, refreshKey]);
  if (!bal) return null; // also hides itself if the database has not been updated yet
  const b = balanceOf(bal);
  return (
    <>
      <section className="rounded-[20px] bg-navy-800 text-white p-5 shadow-[0_14px_30px_-14px_rgba(13,27,110,0.6)]" aria-label="Available balance">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/70">Available balance</div>
            <div className={`text-4xl font-black tracking-tight ${b.available < 0 ? 'text-red-200' : 'text-gold-500'}`}>{naira(b.available)}</div>
          </div>
          <button className="btn bg-white text-navy-900 hover:bg-navy-100 !py-2.5 !px-4 !text-sm shrink-0" onClick={() => setOpen(true)}
            disabled={b.entryCount + b.expenseCount === 0}>Hand over</button>
        </div>
        <div className="mt-3 text-xs text-white/80 leading-relaxed">
          Collected {naira(b.collected)} &minus; Expenses {naira(b.expenses)}
          <span className="block">Cash {naira(b.cash)} &middot; Transfer {naira(b.transfer)}</span>
          {held && Number(held.count) > 0 && (
            <span className="block mt-1 font-semibold text-gold-500">
              Held for {Number(held.count)} pending job{Number(held.count) === 1 ? '' : 's'}: {naira(Number(held.held_cash) + Number(held.held_transfer))} (not included above)
            </span>
          )}
          <span className="block text-white/60">{bal.since ? `Not handed over since ${fmtDateShort(String(bal.since))}` : 'Everything has been handed over.'}</span>
        </div>
      </section>
      {open && <HandoverModal since={bal.since ? String(bal.since) : null} onClose={() => setOpen(false)} onDone={() => { setOpen(false); onChanged?.(); }} />}
    </>
  );
}
