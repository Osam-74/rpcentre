import React, { useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { calcPrice, unitsForAmount } from '../lib/pricing.js';
import { naira } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import { useToast } from './Toast.jsx';
import PaySelect from './PaySelect.jsx';
import RateChips from './RateChips.jsx';
import AdvanceBox from './AdvanceBox.jsx';

const digits = (set, max) => (e) => set(e.target.value.replace(/\D/g, '').slice(0, max));

// One line (printing or photocopy): the input on the left, its price in front of it on the right.
function Line({ type, by, value, onValue, waste, onWaste, rates, hideWaste }) {
  const isPrint = type === 'print';
  const byPrice = by === 'price';
  const n = Math.floor(Number(value)) || 0;
  const rev = useMemo(() => (byPrice ? unitsForAmount(type, n, rates) : null), [byPrice, type, n, rates]);
  const qty = byPrice ? rev.qty : n;
  const price = byPrice ? n : calcPrice(type, qty, rates);
  const unit = isPrint ? (qty === 1 ? 'page' : 'pages') : (qty === 1 ? 'copy' : 'copies');
  const id = `line-${type}`;
  return (
    <div className="rounded-2xl border border-navy-800/10 bg-navy-50/60 p-4">
      <div className="flex items-center justify-between mb-2">
        <label className="label !mb-0" htmlFor={id}>
          {isPrint ? 'Printing' : 'Photocopy'} · {byPrice ? 'amount paid (₦)' : isPrint ? 'pages' : 'copies'}
        </label>
        <span className="text-[11px] font-bold uppercase tracking-wider text-mute">{isPrint ? 'Pages' : 'Copies'}</span>
      </div>
      <div className="flex items-stretch gap-3">
        <input id={id} className="field !text-2xl !py-3 text-center flex-1 min-w-0" inputMode="numeric" value={value} placeholder="0"
          onChange={digits(onValue, byPrice ? 7 : 5)} />
        <div className="w-32 shrink-0 rounded-2xl bg-white border border-navy-800/15 flex flex-col items-center justify-center" aria-live="polite">
          <span className="text-[10px] font-bold uppercase tracking-wider text-mute">Price</span>
          <span className="text-xl font-extrabold text-navy-900">{naira(price)}</span>
        </div>
      </div>
      {byPrice && n > 0 && (
        <p className={`mt-2 text-xs font-semibold ${qty === 0 ? 'text-red-600' : 'text-navy-800'}`}>
          {qty === 0 ? `Less than the price of one ${isPrint ? 'page' : 'copy'}.`
            : `${naira(rev.cost)} buys ${qty} ${unit}${rev.left > 0 ? `; ${naira(rev.left)} is left over` : ''}.`}
        </p>
      )}
      {!hideWaste && (
        <div className="mt-3 flex items-center gap-3">
          <label className="label !mb-0 shrink-0" htmlFor={`${id}-waste`}>Waste (sheets)</label>
          <input id={`${id}-waste`} className="field !text-base !py-2 !w-24 text-center" inputMode="numeric" value={waste} placeholder="0" onChange={digits(onWaste, 5)} />
          <span className="text-xs text-mute">optional</span>
        </div>
      )}
    </div>
  );
}

// A customer who prints AND photocopies: both are typed once, saved together,
// and then show up in their own Printing / Photocopy records.
export default function CombinedForm({ rates, onSaved, title }) {
  const { token } = useSession();
  const toast = useToast();
  const [by, setBy] = useState('qty');
  const [pv, setPv] = useState(''); const [cv, setCv] = useState('');
  const [pw, setPw] = useState(''); const [cw, setCw] = useState('');
  const [pay, setPay] = useState('cash');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [advance, setAdvance] = useState(false);
  const [who, setWho] = useState('');
  const byPrice = by === 'price';

  const calc = (type, v) => {
    const n = Math.floor(Number(v)) || 0;
    const qty = byPrice ? unitsForAmount(type, n, rates).qty : n;
    return { qty, price: byPrice ? n : calcPrice(type, qty, rates), paid: n };
  };
  const p = calc('print', pv); const c = calc('photocopy', cv);
  const total = p.price + c.price;
  const reset = () => { setPv(''); setCv(''); setPw(''); setCw(''); setNote(''); setAdvance(false); setWho(''); };

  const submit = async (e) => {
    e.preventDefault();
    const items = [];
    for (const [type, line, w, label] of [['print', p, pw, 'printing'], ['photocopy', c, cw, 'photocopy']]) {
      if (byPrice && line.paid > 0 && line.qty < 1) { toast(`${naira(line.paid)} is less than the price of one ${type === 'print' ? 'page' : 'copy'} for ${label}.`, 'err'); return; }
      if (line.qty >= 1) items.push({ type, quantity: line.qty, final_price: byPrice ? line.paid : null, waste: Math.floor(Number(w)) || 0 });
    }
    if (!items.length) { toast('Enter printing, photocopy, or both.', 'err'); return; }
    if (advance && !who.trim()) { toast('Enter the customer or representative name.', 'err'); return; }
    setBusy(true);
    try {
      if (advance) {
        const pi = items.find((i) => i.type === 'print'); const ci = items.find((i) => i.type === 'photocopy');
        await api.addPending(token, {
          name: who, print_qty: pi ? p.qty : 0, print_price: pi ? p.price : 0,
          copy_qty: ci ? c.qty : 0, copy_price: ci ? c.price : 0, payment_mode: pay, note,
        });
        toast(`Saved as pending for ${who.trim()}: ${naira(total)} is held until the job is done.`);
        reset(); onSaved?.(); return;
      }
      await api.addEntries(token, items, pay, note);
      toast(`Saved: ${items.map((i) => `${i.type === 'print' ? 'Printing' : 'Photocopy'} ${naira(i.type === 'print' ? p.price : c.price)}`).join(' + ')} = ${naira(total)} (${pay === 'cash' ? 'Cash' : 'Transfer'})`);
      reset(); onSaved?.();
    } catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="card p-5 space-y-5">
      {title && <h2 className="text-xl font-extrabold tracking-tight text-ink">{title}</h2>}
      <div>
        <span className="label">Rates</span>
        <RateChips type="both" rates={rates} />
      </div>
      <div role="radiogroup" aria-label="Enter by" className="grid grid-cols-2 gap-1 rounded-2xl bg-navy-50 border border-navy-800/10 p-1">
        {[['qty', 'By pages / copies'], ['price', 'By price']].map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={by === k} onClick={() => { setBy(k); setPv(''); setCv(''); }}
            className={`rounded-xl py-2.5 text-sm font-bold transition ${by === k ? 'bg-navy-800 text-white shadow-sm' : 'text-navy-800 hover:bg-white'}`}>{label}</button>
        ))}
      </div>

      <Line type="print" by={by} value={pv} onValue={setPv} waste={pw} onWaste={setPw} rates={rates} hideWaste={advance} />
      <Line type="photocopy" by={by} value={cv} onValue={setCv} waste={cw} onWaste={setCw} rates={rates} hideWaste={advance} />

      <div className="rounded-2xl bg-navy-900 text-white p-4 text-center" aria-live="polite">
        <div className="text-[11px] font-bold uppercase tracking-wider text-white/70">Total to pay</div>
        <div className="text-4xl font-black text-gold-500">{naira(total)}</div>
        <div className="mt-1 text-xs text-white/75">Printing {naira(p.price)} + Photocopy {naira(c.price)}</div>
      </div>

      <PaySelect value={pay} onChange={setPay} />
      <AdvanceBox on={advance} onChange={setAdvance} name={who} onName={setWho} />
      <div>
        <label className="label" htmlFor="combo-note">Note <span className="normal-case font-medium">optional</span></label>
        <input id="combo-note" className="field !text-base" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Staff job" />
      </div>
      <button className="btn-gold w-full !py-4 text-lg" disabled={busy || total < 1}>{busy ? 'Saving...' : advance ? `Save both as pending (${pay === 'cash' ? 'Cash' : 'Transfer'})` : `Save both (${pay === 'cash' ? 'Cash' : 'Transfer'})`}</button>
      <p className="text-xs text-mute -mt-2">Each part is saved as its own entry and appears in its own Printing or Photocopy records.</p>
    </form>
  );
}
