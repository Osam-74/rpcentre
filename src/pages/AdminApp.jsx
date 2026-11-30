import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { DEFAULT_RATES } from '../lib/pricing.js';
import { downloadBlob } from '../lib/csv.js';
import { fmtDateTime, naira, fmtDateShort } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import { useToast } from '../components/Toast.jsx';
import Header from '../components/Header.jsx';
import { RatesForm } from '../components/PricingBar.jsx';
import { usePinEntry } from '../components/PinGate.jsx';

function Section({ title, children, hint }) {
  return (
    <section className="card p-5">
      <h2 className="h-serif text-lg">{title}</h2>
      {hint && <p className="text-xs text-mute mt-0.5 mb-3">{hint}</p>}
      <div className={hint ? '' : 'mt-3'}>{children}</div>
    </section>
  );
}

function ChangeAdminPin() {
  const { token } = useSession();
  const toast = useToast();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    if (a !== b) { toast('The two PINs do not match.', 'err'); return; }
    if (a === '0000') { toast('0000 is not allowed.', 'err'); return; }
    setBusy(true);
    try { await api.changeOwnPin(token, a); toast('Admin PIN changed.'); setA(''); setB(''); }
    catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };
  const d = (set) => (e) => set(e.target.value.replace(/\D/g, '').slice(0, 4));
  return (
    <form onSubmit={save} className="grid grid-cols-2 gap-3 items-end">
      <div><label className="label">New admin PIN</label><input className="field tracking-[0.5em]" type="password" inputMode="numeric" value={a} onChange={d(setA)} /></div>
      <div><label className="label">Repeat PIN</label><input className="field tracking-[0.5em]" type="password" inputMode="numeric" value={b} onChange={d(setB)} /></div>
      <button className="btn-navy col-span-2" disabled={busy || a.length !== 4 || b.length !== 4}>Change admin PIN</button>
    </form>
  );
}

const ACTION_LABEL = {
  edit: 'Edited entry', delete: 'Deleted entry', pin_reset: 'Staff PIN reset', admin_pin_change: 'Admin PIN changed',
  rates_change: 'Rates changed', restore: 'Backup restored',
};

function describe(a) {
  const b = a.before || {}; const n = a.after || {};
  const kind = (b.type || n.type) === 'print' ? 'Printing' : (b.type || n.type) ? 'Photocopy' : '';
  if (a.action === 'edit') {
    const parts = [];
    if (b.quantity !== n.quantity) parts.push(`qty ${b.quantity} to ${n.quantity}`);
    if (Number(b.final_price) !== Number(n.final_price)) parts.push(`price ${naira(b.final_price)} to ${naira(n.final_price)}`);
    if ((b.waste_sheets || 0) !== (n.waste_sheets || 0)) parts.push(`waste ${b.waste_sheets || 0} to ${n.waste_sheets || 0}`);
    if ((b.payment_mode || 'cash') !== (n.payment_mode || 'cash')) parts.push(`payment ${b.payment_mode || 'cash'} to ${n.payment_mode || 'cash'}`);
    if ((b.note || '') !== (n.note || '')) parts.push('note changed');
    return `${kind}: ${parts.join(', ') || 'no visible change'}`;
  }
  if (a.action === 'delete') return `${kind}: ${b.quantity} x, ${naira(b.final_price)}, ${b.payment_mode || 'cash'} (saved ${fmtDateTime(b.created_at)})`;
  if (a.action === 'rates_change') return `Print ${naira(b.print_bundle_price)}/${naira(b.print_single_price)}, Copy ${naira(b.copy_bundle_price)}/${naira(b.copy_single_price)} to Print ${naira(n.print_bundle_price)}/${naira(n.print_single_price)}, Copy ${naira(n.copy_bundle_price)}/${naira(n.copy_single_price)}`;
  if (a.action === 'restore') return `${n.entries_added} entries added`;
  return '';
}

function Audit() {
  const { token } = useSession();
  const [rows, setRows] = useState(null);
  useEffect(() => { api.admin.audit(token).then(setRows).catch(() => setRows([])); }, [token]);
  if (!rows) return <p className="text-sm text-mute">Loading...</p>;
  if (!rows.length) return <p className="text-sm text-mute">Nothing has been edited or deleted yet.</p>;
  return (
    <div className="overflow-x-auto -mx-5">
      <table className="w-full min-w-[560px]">
        <thead><tr><th>When</th><th>Action</th><th>Details</th></tr></thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <td className="whitespace-nowrap">{fmtDateTime(a.created_at)}</td>
              <td className="font-bold whitespace-nowrap">{ACTION_LABEL[a.action] || a.action}</td>
              <td className="text-mute">{describe(a)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Backups() {
  const { token } = useSession();
  const toast = useToast();
  const fileRef = useRef(null);
  const [list, setList] = useState([]);
  const load = useCallback(() => api.admin.listBackups(token).then(setList).catch(() => {}), [token]);
  useEffect(() => { load(); }, [load]);

  const exportAll = async () => {
    try {
      const data = await api.admin.exportAll(token);
      downloadBlob(JSON.stringify(data, null, 2), `reprography_backup_${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
      toast('Backup downloaded.');
    } catch (e) { toast(e.message, 'err'); }
  };
  const restoreFile = async (file) => {
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.entries)) throw new Error('This is not a valid backup file.');
      const r = await api.admin.restore(token, data);
      toast(`Restore done. ${r.entries_added} missing entries added.`);
    } catch (e) { toast(e.message || 'Could not restore.', 'err'); }
  };
  const dlDaily = async (b) => {
    try { downloadBlob(JSON.stringify(await api.admin.getBackup(token, b.id), null, 2), `reprography_daily_${b.backup_day}.json`, 'application/json'); }
    catch (e) { toast(e.message, 'err'); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button className="btn-navy" onClick={exportAll}>Download full backup (JSON)</button>
        <button className="btn-ghost" onClick={() => fileRef.current?.click()}>Restore from file</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) restoreFile(f); e.target.value = ''; }} />
      </div>
      <p className="text-xs text-mute">Restore only adds entries that are missing. It never overwrites or deletes existing records.</p>
      <div>
        <div className="label">Automatic daily backups (last 60 days)</div>
        {!list.length ? <p className="text-sm text-mute">The first one is created the next time staff log in.</p> : (
          <ul className="divide-y divide-navy-800/10 border border-navy-800/10 rounded-xl max-h-64 overflow-y-auto">
            {list.map((b) => (
              <li key={b.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span><b>{fmtDateShort(b.backup_day)}</b> <span className="text-mute">({b.entry_count} entries)</span></span>
                <button className="btn-ghost btn-sm" onClick={() => dlDaily(b)}>Download</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function AdminApp() {
  const { token } = useSession();
  const toast = useToast();
  const [rates, setRates] = useState(DEFAULT_RATES);
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => { api.getRates().then(setRates).catch(() => {}); }, []);

  const reset = async () => {
    try { await api.admin.resetStaffPin(token); toast('Staff PIN reset to 0000. Staff must set a new one at next login.'); }
    catch (e) { toast(e.message, 'err'); } finally { setConfirmReset(false); }
  };

  return (
    <div className="pb-16">
      <Header right={<Link to="/" className="btn-ghost btn-sm !py-2.5 !text-navy-900">Staff app</Link>} />
      <main className="mx-auto max-w-3xl px-4 mt-4 space-y-4">
        <div className="rounded-xl bg-gold-100 text-navy-900 px-4 py-2.5 text-sm font-bold">Admin area</div>

        <Section title="Staff PIN" hint="If staff forget their PIN, reset it here. It goes back to 0000 and they must choose a new one at the next login.">
          {!confirmReset ? (
            <button className="btn-danger" onClick={() => setConfirmReset(true)}>Reset staff PIN</button>
          ) : (
            <div className="flex flex-wrap gap-2 items-center">
              <span className="text-sm font-bold">Reset staff PIN to 0000?</span>
              <button className="btn-danger btn-sm" onClick={reset}>Yes, reset</button>
              <button className="btn-ghost btn-sm" onClick={() => setConfirmReset(false)}>Cancel</button>
            </div>
          )}
        </Section>

        <Section title="Admin PIN"><ChangeAdminPin /></Section>
        <Section title="Pricing rules" hint="New rates apply to new entries only. Old entries keep the price they were saved with.">
          <RatesForm key={JSON.stringify(rates)} rates={rates} onSaved={setRates} />
        </Section>
        <Section title="Export and backup"><Backups /></Section>
        <Section title="Audit trail" hint="Every edit and delete, with what changed and when."><Audit /></Section>
      </main>
    </div>
  );
}
