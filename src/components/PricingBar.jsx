import React, { useState } from 'react';
import { api, ApiError } from '../lib/api.js';
import { naira } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import { useToast } from './Toast.jsx';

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
      <label className="label">{label} (₦)</label>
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
