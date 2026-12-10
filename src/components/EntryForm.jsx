import React, { useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { calcPrice, unitsForAmount } from '../lib/pricing.js';
import { naira } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import { useToast } from './Toast.jsx';
import PaySelect from './PaySelect.jsx';
import RateChips from './RateChips.jsx';
import AdvanceBox from './AdvanceBox.jsx';

export default function EntryForm({ type, rates, onSaved, title }) {
  const { token } = useSession();
  const toast = useToast();
  const isPrint = type === 'print';
  const [by, setBy] = useState('qty'); // 'qty' = type pages/copies, 'price' = type the amount paid
  const [qty, setQty] = useState('');
  const [paid, setPaid] = useState('');
  const [override, setOverride] = useState('');
  const [waste, setWaste] = useState('');
  const [note, setNote] = useState('');
  const [pay, setPay] = useState('cash');
  const [busy, setBusy] = useState(false);
  const [advance, setAdvance] = useState(false); // paid in advance, job not done yet
  const [who, setWho] = useState('');

  const unitOne = isPrint ? 'page' : 'copy';
  const unitMany = isPrint ? 'pages' : 'copies';
  const unit = unitMany;
  const nUnits = (n) => (n === 1 ? unitOne : unitMany);
  const byPrice = by === 'price';
  const paidNum = Math.floor(Number(paid)) || 0;
  // By price: work out how many pages/copies that amount buys (and what is left over).
  const rev = useMemo(() => (byPrice ? unitsForAmount(type, paidNum, rates) : null), [byPrice, type, paidNum, rates]);
  const q = byPrice ? rev.qty : Math.floor(Number(qty)) || 0;
  const calc = useMemo(() => calcPrice(type, q, rates), [type, q, rates]);
  // By price: the amount the customer actually paid is the final price (if it differs from the standard price, it is a reduced/odd amount).
  const hasOverride = byPrice ? paidNum > 0 : override.trim() !== '';
  const final = byPrice ? paidNum : hasOverride ? Number(override) : calc;
  const adjusted = hasOverride && final !== calc;

  // Payment mode is kept between entries (most jobs in a row use the same mode).
  const reset = () => { setQty(''); setPaid(''); setOverride(''); setWaste(''); setNote(''); setAdvance(false); setWho(''); };

  const submit = async (e) => {
    e.preventDefault();
    if (byPrice && paidNum < 1) { toast('Enter the amount paid.', 'err'); return; }
    if (byPrice && q < 1) { toast(`${naira(paidNum)} is less than the price of one ${isPrint ? 'page' : 'copy'}.`, 'err'); return; }
    if (!byPrice && q < 1) { toast(`Enter the number of ${unit}.`, 'err'); return; }
    if (hasOverride && (!Number.isFinite(final) || final < 0)) { toast('Enter a valid price.', 'err'); return; }
    if (advance && !who.trim()) { toast('Enter the customer or representative name.', 'err'); return; }
    if (advance && !(final >= 1)) { toast('Enter a price above ₦0 for a job paid in advance.', 'err'); return; }
    setBusy(true);
    try {
      if (advance) {
        await api.addPending(token, {
          name: who, print_qty: isPrint ? q : 0, print_price: isPrint ? final : 0,
          copy_qty: isPrint ? 0 : q, copy_price: isPrint ? 0 : final, payment_mode: pay, note,
        });
        toast(`Saved as pending for ${who.trim()}: ${naira(final)} is held until the job is done.`);
        reset(); onSaved?.(); return;
      }
      await api.addEntry(token, {
        type, quantity: q, final_price: hasOverride ? final : null,
        waste: Math.max(0, Math.floor(Number(waste)) || 0), note, payment_mode: pay,
      });
      toast(`${isPrint ? 'Printing' : 'Photocopy'} saved: ${naira(final)} (${pay === 'cash' ? 'Cash' : 'Transfer'})`);
      reset();
      onSaved?.();
    } catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="card p-5 space-y-5">
      {title && <h2 className="text-xl font-extrabold tracking-tight text-ink">{title}</h2>}
      <div>
        <span className="label">Rates</span>
        <RateChips type={type} rates={rates} />
      </div>
      <div role="radiogroup" aria-label="Enter by" className="grid grid-cols-2 gap-1 rounded-xl bg-navy-50 border border-navy-800/10 p-1">
        {[['qty', isPrint ? 'By pages' : 'By copies'], ['price', 'By price']].map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={by === k} onClick={() => setBy(k)}
            className={`rounded-lg py-2.5 text-sm font-bold transition ${by === k ? 'bg-navy-800 text-white shadow-sm' : 'text-navy-800 hover:bg-white'}`}>{label}</button>
        ))}
      </div>

      {!byPrice ? (
        <div>
          <label className="label">{isPrint ? 'Number of pages' : 'Number of copies'}</label>
          <div className="flex items-stretch gap-3">
            <button type="button" aria-label={`One ${unitOne} less`} onClick={() => setQty(String(Math.max(0, q - 1) || ''))}
              className="w-14 shrink-0 rounded-2xl border border-navy-800/20 bg-white text-navy-800 text-3xl font-bold active:scale-95 transition">&minus;</button>
            <input className="field !text-3xl !py-4 text-center min-w-0" inputMode="numeric" autoFocus value={qty}
              onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder="0" />
            <button type="button" aria-label={`One ${unitOne} more`} onClick={() => setQty(String(Math.min(99999, q + 1)))}
              className="w-14 shrink-0 rounded-2xl border border-navy-800/20 bg-white text-navy-800 text-3xl font-bold active:scale-95 transition">+</button>
          </div>
        </div>
      ) : (
        <div>
          <label className="label">Amount paid (₦)</label>
          <input className="field !text-3xl !py-4 text-center" inputMode="numeric" autoFocus value={paid}
            onChange={(e) => setPaid(e.target.value.replace(/\D/g, '').slice(0, 7))} placeholder="0" />
          <div className="mt-3 rounded-xl bg-white border border-navy-800/10 px-4 py-3 text-center" aria-live="polite">
            <div className="text-[11px] font-bold uppercase tracking-wider text-mute">That is</div>
            <div className="font-serif text-3xl font-black text-navy-900">{q} <span className="text-xl">{nUnits(q)}</span></div>
            {paidNum > 0 && rev.left > 0 && q > 0 && (
              <div className="mt-1 text-xs font-semibold text-gold-600">{naira(rev.cost)} buys {q} {nUnits(q)}; {naira(rev.left)} is left over.</div>
            )}
            {paidNum > 0 && q === 0 && (
              <div className="mt-1 text-xs font-semibold text-red-600">Less than the price of one {isPrint ? 'page' : 'copy'}.</div>
            )}
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-navy-50 border border-navy-800/10 p-4 text-center">
        <div className="text-[11px] font-bold uppercase tracking-wider text-mute">Price</div>
        <div className="text-[40px] leading-tight font-black tracking-tight text-navy-900">{naira(final || 0)}</div>
        {adjusted && (
          <div className="mt-1 text-sm text-mute">
            Standard price: <span className="line-through">{naira(calc)}</span>
          </div>
        )}
      </div>

      <div className={`grid gap-3 ${byPrice ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {!byPrice && (
          <div>
            <label className="label">Price override (₦) <span className="normal-case font-medium">optional</span></label>
            <input className="field" inputMode="numeric" value={override} placeholder={String(calc || '')}
              onChange={(e) => setOverride(e.target.value.replace(/\D/g, '').slice(0, 7))} />
          </div>
        )}
        {!advance && (
          <div>
            <label className="label">Waste (sheets) <span className="normal-case font-medium">optional</span></label>
            <input className="field" inputMode="numeric" value={waste} placeholder="0"
              onChange={(e) => setWaste(e.target.value.replace(/\D/g, '').slice(0, 5))} />
          </div>
        )}
      </div>

      <PaySelect value={pay} onChange={setPay} />
      <AdvanceBox on={advance} onChange={setAdvance} name={who} onName={setWho} />

      <div>
        <label className="label">Note <span className="normal-case font-medium">optional</span></label>
        <input className="field !text-base" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Staff job, reduced price" />
      </div>

      <button className="btn-gold w-full !py-4 text-lg" disabled={busy || q < 1}>{busy ? 'Saving...' : advance ? `Save as pending (${pay === 'cash' ? 'Cash' : 'Transfer'})` : `Save entry (${pay === 'cash' ? 'Cash' : 'Transfer'})`}</button>
    </form>
  );
}
