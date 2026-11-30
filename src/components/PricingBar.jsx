import React, { useState } from 'react';
import { api, ApiError } from '../lib/api.js';
import { naira } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import { useToast } from './Toast.jsx';

function Rate({ label, value }) {
  return (
    <div className="flex items-baseline justify-between gap-2 sm:block">
      <div className="text-[11px] font-bold uppercase tracking-wider text-mute">{label}</div>
      <div className="text-lg font-extrabold text-navy-900">{naira(value)}</div>
    </div>
  );
}

// Rates editor. Used by the staff app (asks for admin PIN) and the admin area.
export function RatesForm({ rates, onSaved, onCancel }) {
  const { token } = useSession();
  const toast = useToast();
  const [v, setV] = useState({ ...rates });
  const [adminPin, setAdminPin] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const nums = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x)]));
      if (Object.values(nums).some((n) => !Number.isFinite(n) || n < 0)) throw new ApiError('BAD', 'Enter valid amounts.');
      const saved = await api.setRates(token, adminPin, nums);
      toast('Rates updated. They apply to new entries only.');
      onSaved(saved);
    } catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };

  const F = ({ k, label }) => (
    <div>
      <label className="label">{label} (\u20A6)</label>
      <input className="field" inputMode="numeric" value={v[k]} onChange={set(k)} />
    </div>
  );

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <F k="print_bundle_price" label="Print: 2 pages" />
        <F k="print_single_price" label="Print: 1 page" />
        <F k="copy_bundle_price" label="Copy: 3 copies" />
        <F k="copy_single_price" label="Copy: 1 copy" />
      </div>
      <div>
        <label className="label">Admin PIN</label>
        <input className="field tracking-[0.5em]" type="password" inputMode="numeric" maxLength={4} value={adminPin}
          onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, ''))} placeholder={'\u2022\u2022\u2022\u2022'} autoComplete="off" />
      </div>
      <p className="text-xs text-mute">New rates apply only to new entries. Old entries keep the price they were saved with.</p>
      <div className="flex gap-3">
        {onCancel && <button type="button" onClick={onCancel} className="btn-ghost flex-1">Cancel</button>}
        <button className="btn-gold flex-1" disabled={busy || adminPin.length !== 4}>{busy ? 'Saving...' : 'Save rates'}</button>
      </div>
    </form>
  );
}

export default function PricingBar({ rates, onRatesChange }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="card px-4 py-3 mt-4">
        <div className="flex items-center justify-between mb-2">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-navy-800">Current pricing</div>
          <button onClick={() => setOpen(true)} className="btn-ghost btn-sm">Edit</button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2">
          <Rate label="Printing: 2 pages" value={rates.print_bundle_price} />
          <Rate label="Printing: 1 page" value={rates.print_single_price} />
          <Rate label="Photocopy: 3 copies" value={rates.copy_bundle_price} />
          <Rate label="Photocopy: 1 copy" value={rates.copy_single_price} />
        </div>
      </div>
      {open && (
        <div className="fixed inset-0 z-[9000] bg-navy-950/60 flex items-end sm:items-center justify-center p-3" onClick={() => setOpen(false)}>
          <div className="card p-5 w-full max-w-md pop" onClick={(e) => e.stopPropagation()}>
            <h2 className="h-serif text-xl mb-4">Edit pricing</h2>
            <RatesForm rates={rates} onCancel={() => setOpen(false)} onSaved={(r) => { onRatesChange(r); setOpen(false); }} />
          </div>
        </div>
      )}
    </>
  );
}
