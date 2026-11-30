import React, { useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { calcPrice } from '../lib/pricing.js';
import { naira } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import { useToast } from './Toast.jsx';
import PaySelect from './PaySelect.jsx';

export default function EntryForm({ type, rates, onSaved }) {
  const { token } = useSession();
  const toast = useToast();
  const isPrint = type === 'print';
  const [qty, setQty] = useState('');
  const [override, setOverride] = useState('');
  const [waste, setWaste] = useState('');
  const [note, setNote] = useState('');
  const [pay, setPay] = useState('cash');
  const [busy, setBusy] = useState(false);

  const q = Math.floor(Number(qty)) || 0;
  const calc = useMemo(() => calcPrice(type, q, rates), [type, q, rates]);
  const hasOverride = override.trim() !== '';
  const final = hasOverride ? Number(override) : calc;
  const adjusted = hasOverride && final !== calc;

  // Payment mode is kept between entries (most jobs in a row use the same mode).
  const reset = () => { setQty(''); setOverride(''); setWaste(''); setNote(''); };

  const submit = async (e) => {
    e.preventDefault();
    if (q < 1) { toast(`Enter the number of ${isPrint ? 'pages' : 'copies'}.`, 'err'); return; }
    if (hasOverride && (!Number.isFinite(final) || final < 0)) { toast('Enter a valid price.', 'err'); return; }
    setBusy(true);
    try {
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
      <div>
        <label className="label">{isPrint ? 'Number of pages' : 'Number of copies'}</label>
        <input className="field !text-3xl !py-4 text-center" inputMode="numeric" autoFocus value={qty}
          onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder="0" />
      </div>

      <div className="rounded-2xl bg-navy-50 border border-navy-800/10 p-4 text-center">
        <div className="text-[11px] font-bold uppercase tracking-wider text-mute">Price</div>
        <div className={`font-serif text-4xl font-black ${adjusted ? 'text-gold-600' : 'text-navy-900'}`}>{naira(final || 0)}</div>
        {adjusted && (
          <div className="mt-1 text-sm text-mute">
            <span className="inline-block rounded-full bg-gold-100 text-gold-600 font-bold text-xs px-2 py-0.5 mr-2">Adjusted</span>
            Calculated: <span className="line-through">{naira(calc)}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Price override (\u20A6) <span className="normal-case font-medium">optional</span></label>
          <input className="field" inputMode="numeric" value={override} placeholder={String(calc || '')}
            onChange={(e) => setOverride(e.target.value.replace(/\D/g, '').slice(0, 7))} />
        </div>
        <div>
          <label className="label">Waste (sheets) <span className="normal-case font-medium">optional</span></label>
          <input className="field" inputMode="numeric" value={waste} placeholder="0"
            onChange={(e) => setWaste(e.target.value.replace(/\D/g, '').slice(0, 5))} />
        </div>
      </div>

      <PaySelect value={pay} onChange={setPay} />

      <div>
        <label className="label">Note <span className="normal-case font-medium">optional</span></label>
        <input className="field !text-base" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Staff job, reduced price" />
      </div>

      <button className="btn-gold w-full !py-4 text-lg" disabled={busy || q < 1}>{busy ? 'Saving...' : `Save entry (${pay === 'cash' ? 'Cash' : 'Transfer'})`}</button>
    </form>
  );
}
