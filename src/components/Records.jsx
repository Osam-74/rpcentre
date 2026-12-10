import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { endOfDayISO, fmtDateTime, fmtTime, naira, startOfDayISO, ymd } from '../lib/format.js';
import { summarise } from '../lib/summary.js';
import { downloadFullCsv, downloadFullPdf } from '../lib/exports.js';
import { useSession } from '../lib/session.jsx';
import { useToast } from './Toast.jsx';
import DateRange from './DateRange.jsx';
import { calcPrice } from '../lib/pricing.js';
import PaySelect from './PaySelect.jsx';
import { useExpenses } from './Expenses.jsx';
import { payOf, payLabel } from '../lib/summary.js';

function Modal({ children, onClose }) {
  return (
    <div className="fixed inset-0 z-[9000] bg-navy-950/60 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="card p-5 w-full max-w-md pop max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  );
}

function EditModal({ entry, rates, onClose, onSaved }) {
  const { token } = useSession();
  const toast = useToast();
  const isPrint = entry.type === 'print';
  const [qty, setQty] = useState(String(entry.quantity));
  const [price, setPrice] = useState(String(Math.round(entry.final_price)));
  const [waste, setWaste] = useState(String(entry.waste_sheets || 0));
  const [note, setNote] = useState(entry.note || '');
  const [pay, setPay] = useState(payOf(entry));
  const [busy, setBusy] = useState(false);
  const [touchedPrice, setTouchedPrice] = useState(false);
  const [moving, setMoving] = useState(false);   // 'Job not done yet' panel
  const [who, setWho] = useState('');

  const q = Math.floor(Number(qty)) || 0;
  // When the quantity changes and the price hasn't been touched by hand, follow the rates.
  const changedQty = q !== entry.quantity;
  const suggested = calcPrice(entry.type, q, rates);

  const save = async () => {
    if (q < 1) { toast('Quantity must be at least 1.', 'err'); return; }
    setBusy(true);
    try {
      // Price left alone after changing quantity: send null so the server recalculates.
      const useCalc = changedQty && !touchedPrice;
      await api.updateEntry(token, entry.id, {
        quantity: q,
        final_price: useCalc ? null : Number(price),
        waste: Math.max(0, Math.floor(Number(waste)) || 0),
        note,
        payment_mode: pay,
      });
      toast('Entry updated.');
      onSaved();
    } catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };

  const toPending = async () => {
    setBusy(true);
    try {
      await api.entryToPending(token, entry.id, who);
      toast(`Moved to Pending for ${who.trim()}. ${naira(entry.final_price)} is no longer in the balance until the job is done.`);
      onSaved();
    } catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <Modal onClose={onClose}>
      <h2 className="h-serif text-xl mb-1">Edit {isPrint ? 'printing' : 'photocopy'} entry</h2>
      <p className="text-xs text-mute mb-4">Saved {fmtDateTime(entry.created_at)}. Calculated price was {naira(entry.calculated_price)}.</p>
      <div className="space-y-4">
        <div>
          <label className="label">{isPrint ? 'Pages' : 'Copies'}</label>
          <input className="field" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} />
        </div>
        <div>
          <label className="label">Final price (₦)</label>
          <input className="field" inputMode="numeric"
            value={changedQty && !touchedPrice ? String(suggested) : price}
            onChange={(e) => { setTouchedPrice(true); setPrice(e.target.value.replace(/\D/g, '')); }} />
          {changedQty && !touchedPrice && <p className="text-xs text-mute mt-1">Recalculated from the current rates. Type a price to override.</p>}
        </div>
        <div>
          <label className="label">Waste (sheets)</label>
          <input className="field" inputMode="numeric" value={waste} onChange={(e) => setWaste(e.target.value.replace(/\D/g, ''))} />
        </div>
        <PaySelect value={pay} onChange={setPay} />
        <div>
          <label className="label">Note</label>
          <input className="field !text-base" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </div>
        <div className="flex gap-3">
          <button className="btn-ghost flex-1" onClick={onClose}>Cancel</button>
          <button className="btn-gold flex-1" onClick={save} disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</button>
        </div>

        <div className="rounded-2xl border border-gold-600/50 bg-gold-100/60 p-4">
          {!moving ? (
            <>
              <p className="text-sm font-bold text-ink">Job not done yet?</p>
              <p className="text-xs text-mute mt-0.5">If this was saved as done by mistake, move it back to Pending. It leaves the records and the balance until the job is done.</p>
              <button className="btn-ghost btn-sm mt-3" onClick={() => setMoving(true)}>Move to Pending</button>
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-bold text-ink">Move {naira(entry.final_price)} back to Pending?</p>
              <div>
                <label className="label" htmlFor="mv-name">Customer or representative name</label>
                <input id="mv-name" className="field !text-base !py-2.5" value={who} maxLength={60} onChange={(e) => setWho(e.target.value)} placeholder="e.g. Chidi (Law 200)" autoFocus />
              </div>
              <p className="text-xs text-mute">It is moved exactly as it was saved. Save any changes above first. Waste is entered again when you mark the job done.</p>
              <div className="flex gap-2">
                <button className="btn-navy flex-1" onClick={toPending} disabled={busy || !who.trim()}>{busy ? 'Moving...' : 'Move to Pending'}</button>
                <button className="btn-ghost" onClick={() => setMoving(false)}>Back</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function DeleteModal({ entry, onClose, onDeleted }) {
  const { token } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const del = async () => {
    setBusy(true);
    try { await api.deleteEntry(token, entry.id); toast('Entry deleted.'); onDeleted(); }
    catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={onClose}>
      <h2 className="h-serif text-xl mb-2">Delete this entry?</h2>
      <p className="text-sm text-mute mb-5">
        {entry.type === 'print' ? 'Printing' : 'Photocopy'}, {entry.quantity} {entry.type === 'print' ? 'page(s)' : 'copy(ies)'}, {naira(entry.final_price)} ({payLabel(payOf(entry))}), saved {fmtDateTime(entry.created_at)}.
        A copy is kept in the admin audit trail.
      </p>
      <div className="flex gap-3">
        <button className="btn-ghost flex-1" onClick={onClose}>Keep it</button>
        <button className="btn-danger flex-1" onClick={del} disabled={busy}>{busy ? 'Deleting...' : 'Delete'}</button>
      </div>
    </Modal>
  );
}

export function useEntries(from, to, refreshKey = 0) {
  const { token, lock } = useSession();
  const toast = useToast();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEntries((await api.listEntries(token, startOfDayISO(from), endOfDayISO(to))) || []);
    } catch (e) {
      if (e.code === 'SESSION_EXPIRED') lock(); else toast(e.message, 'err');
    } finally { setLoading(false); }
  }, [token, from, to, lock, toast]);
  useEffect(() => { load(); }, [load, refreshKey]);
  return { entries, loading, reload: load };
}

export default function Records({ type, rates, refreshKey, onChanged }) {
  const today = ymd();
  const [range, setRange] = useState({ from: today, to: today });
  const { entries, loading, reload } = useEntries(range.from, range.to, refreshKey);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const { expenses } = useExpenses(range.from, range.to, refreshKey);
  const isAll = type === 'all';           // "Both" mode: printing and photocopy together
  const isPrint = type === 'print';
  const rows = isAll ? entries : entries.filter((e) => e.type === type);
  const s = summarise(rows);
  const bucket = isAll
    ? { jobs: s.print.jobs + s.photocopy.jobs, qty: null, amount: s.grand }
    : isPrint ? s.print : s.photocopy;
  const nothingToDownload = !entries.length && !expenses.length;
  const sp = summarise(rows); // cash/transfer split for this mode only
  const changed = () => { setEditing(null); setDeleting(null); reload(); onChanged?.(); };

  return (
    <div className="space-y-4">
      <DateRange {...range} onChange={setRange} />

      <div className="card overflow-hidden">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="h-serif text-lg">{isAll ? 'All' : isPrint ? 'Printing' : 'Photocopy'} records</div>
            <div className="text-xs text-mute">
              {bucket.jobs} job(s), {isAll ? `${s.print.qty} page(s) and ${s.photocopy.qty} copy(ies)` : `${bucket.qty} ${isPrint ? 'page(s)' : 'copy(ies)'}`}, {s.waste} waste sheet(s), <b className="text-navy-900">{naira(bucket.amount)}</b>
              <span className="block mt-0.5">Cash {naira(sp.cash)} &middot; Transfer {naira(sp.transfer)}</span>
            </div>
          </div>
          <div className="flex gap-2">
            <button className="btn-ghost btn-sm" disabled={nothingToDownload} onClick={() => downloadFullCsv(entries, range.from, range.to, expenses)}>Excel/CSV</button>
            <button className="btn-ghost btn-sm" disabled={nothingToDownload} onClick={() => downloadFullPdf(entries, range.from, range.to, expenses)}>PDF</button>
          </div>
        </div>
        <p className="px-4 pb-2 text-[11px] text-mute">Downloads include every printing and photocopy entry in the selected dates, with the expenses in their own table after them.</p>

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr>
                <th>Time</th>{isAll && <th>Type</th>}<th>{isAll ? 'Qty' : isPrint ? 'Pages' : 'Copies'}</th><th>Price</th><th>Waste</th><th>Payment</th><th>By</th><th>Note</th><th />
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={9} className="text-center text-mute py-8">Loading...</td></tr>}
              {!loading && rows.length === 0 && <tr><td colSpan={9} className="text-center text-mute py-8">No {isAll ? '' : isPrint ? 'printing ' : 'photocopy '}records for these dates.</td></tr>}
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap">
                    <div className="font-semibold">{range.from === range.to ? fmtTime(e.created_at) : fmtDateTime(e.created_at)}</div>
                    {e.edited && <div className="text-[11px] text-gold-600 font-bold">Edited {fmtTime(e.updated_at)}</div>}
                  </td>
                  {isAll && <td className="font-semibold">{e.type === 'print' ? 'Printing' : 'Photocopy'}</td>}
                  <td className="font-bold">{e.quantity}</td>
                  <td className="whitespace-nowrap">
                    <div className="font-extrabold text-navy-900">{naira(e.final_price)}</div>
                    {e.adjusted && <div className="text-[10px] text-mute/70 line-through leading-tight">{naira(e.calculated_price)}</div>}
                  </td>
                  <td>{e.waste_sheets || <span className="text-mute">-</span>}</td>
                  <td>
                    <span className={`rounded-full text-xs font-bold px-2 py-0.5 ${payOf(e) === 'transfer' ? 'bg-navy-100 text-navy-800' : 'bg-emerald-50 text-emerald-700'}`}>{payLabel(payOf(e))}</span>
                  </td>
                  <td className="whitespace-nowrap text-sm">{e.staff_name || <span className="text-mute">-</span>}</td>
                  <td className="max-w-[200px] break-words">{e.note || <span className="text-mute">-</span>}</td>
                  <td className="whitespace-nowrap">
                    {e.handover_id ? <span className="text-[11px] font-bold text-mute">Handed over</span> : (
                      <div className="flex gap-1.5">
                        <button className="btn-ghost btn-sm" onClick={() => setEditing(e)}>Edit</button>
                        <button className="btn-sm btn rounded-lg bg-red-50 text-red-700 border border-red-200" onClick={() => setDeleting(e)}>Delete</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Phones: one card per entry instead of a wide table */}
        <div className="sm:hidden border-t border-navy-800/10">
          {loading && <p className="text-center text-mute py-8 text-sm">Loading...</p>}
          {!loading && rows.length === 0 && <p className="text-center text-mute py-8 text-sm">No {isAll ? '' : isPrint ? 'printing ' : 'photocopy '}records for these dates.</p>}
          <ul className="divide-y divide-navy-800/10">
            {rows.map((e) => (
              <li key={e.id} className="px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-ink">
                      {e.quantity} {e.type === 'print' ? (e.quantity === 1 ? 'page' : 'pages') : (e.quantity === 1 ? 'copy' : 'copies')}
                      {isAll && <span className="ml-2 text-xs font-bold text-navy-700">{e.type === 'print' ? 'Printing' : 'Photocopy'}</span>}
                    </div>
                    <div className="text-xs text-mute mt-0.5">
                      {range.from === range.to ? fmtTime(e.created_at) : fmtDateTime(e.created_at)}
                      {e.edited ? ' · Edited' : ''}{e.staff_name ? ` · ${e.staff_name}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-extrabold text-navy-900">{naira(e.final_price)}</div>
                    {e.adjusted && <div className="text-[10px] text-mute/70 line-through leading-tight">{naira(e.calculated_price)}</div>}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className={`rounded-full font-bold px-2 py-0.5 ${payOf(e) === 'transfer' ? 'bg-navy-100 text-navy-800' : 'bg-emerald-50 text-emerald-700'}`}>{payLabel(payOf(e))}</span>
                  {e.waste_sheets > 0 && <span className="text-mute">Waste {e.waste_sheets}</span>}
                  {e.note && <span className="text-mute break-words">{e.note}</span>}
                </div>
                <div className="mt-2.5">
                  {e.handover_id ? <span className="text-[11px] font-bold text-mute">Handed over</span> : (
                    <div className="flex gap-2">
                      <button className="btn-ghost btn-sm" onClick={() => setEditing(e)}>Edit</button>
                      <button className="btn-sm btn rounded-lg bg-red-50 text-red-700 border border-red-200" onClick={() => setDeleting(e)}>Delete</button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {editing && <EditModal entry={editing} rates={rates} onClose={() => setEditing(null)} onSaved={changed} />}
      {deleting && <DeleteModal entry={deleting} onClose={() => setDeleting(null)} onDeleted={changed} />}
    </div>
  );
}
