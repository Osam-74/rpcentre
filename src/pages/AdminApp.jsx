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


// 4-digit temporary PIN input (digits only).
const digits = (set) => (e) => set(e.target.value.replace(/\D/g, '').slice(0, 4));

function StaffRow({ st, onChanged }) {
  const { token } = useSession();
  const toast = useToast();
  const [mode, setMode] = useState(null); // 'rename' | 'reset' | 'remove'
  const [name, setName] = useState(st.name);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => { setMode(null); setPin(''); setName(st.name); };
  const run = async (fn, okMsg) => {
    setBusy(true);
    try { await fn(); toast(okMsg); close(); onChanged(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <li className={`py-3 ${st.active ? '' : 'opacity-60'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-bold text-navy-900 truncate">{st.name}{!st.active && <span className="ml-2 text-xs font-bold text-mute">(removed)</span>}</div>
          <div className="text-xs text-mute">
            {st.active ? (st.pin_changed ? 'PIN set' : 'Has not set their own PIN yet') : 'Cannot log in'} {'\u00B7'} {Number(st.entry_count)} {Number(st.entry_count) === 1 ? 'entry' : 'entries'}
          </div>
        </div>
        {!mode && (
          <div className="flex flex-wrap gap-1.5">
            {st.active ? (
              <>
                <button className="btn-ghost btn-sm" onClick={() => setMode('rename')}>Rename</button>
                <button className="btn-ghost btn-sm" onClick={() => setMode('reset')}>Reset PIN</button>
                <button className="btn-sm btn rounded-lg bg-red-50 text-red-700 border border-red-200" onClick={() => setMode('remove')}>Remove</button>
              </>
            ) : (
              <button className="btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api.admin.setStaffActive(token, st.id, true), `${st.name} restored.`)}>Restore</button>
            )}
          </div>
        )}
      </div>

      {mode === 'rename' && (
        <form className="mt-2 flex flex-wrap gap-2 items-center" onSubmit={(e) => { e.preventDefault(); run(() => api.admin.renameStaff(token, st.id, name), 'Name updated.'); }}>
          <input className="field !w-auto flex-1 min-w-[160px]" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
          <button className="btn-navy btn-sm" disabled={busy || !name.trim()}>Save</button>
          <button type="button" className="btn-ghost btn-sm" onClick={close}>Cancel</button>
        </form>
      )}
      {mode === 'reset' && (
        <form className="mt-2 flex flex-wrap gap-2 items-center" onSubmit={(e) => { e.preventDefault(); run(() => api.admin.resetStaffPin(token, st.id, pin), `PIN reset. ${st.name} must choose a new one at next login.`); }}>
          <input className="field !w-32 tracking-[0.5em] text-center" type="password" inputMode="numeric" placeholder="Temp PIN" value={pin} onChange={digits(setPin)} autoFocus />
          <button className="btn-navy btn-sm" disabled={busy || pin.length !== 4}>Set temporary PIN</button>
          <button type="button" className="btn-ghost btn-sm" onClick={close}>Cancel</button>
          <p className="basis-full text-xs text-mute">Tell {st.name} this PIN. They will be asked to choose their own when they log in.</p>
        </form>
      )}
      {mode === 'remove' && (
        <div className="mt-2 flex flex-wrap gap-2 items-center">
          <span className="text-sm font-bold">Remove {st.name}? Their PIN stops working. Their past entries keep their name.</span>
          <button className="btn-danger btn-sm" disabled={busy} onClick={() => run(() => api.admin.setStaffActive(token, st.id, false), `${st.name} removed.`)}>Yes, remove</button>
          <button className="btn-ghost btn-sm" onClick={close}>Cancel</button>
        </div>
      )}
    </li>
  );
}

function StaffManager({ onChanged }) {
  const { token } = useSession();
  const toast = useToast();
  const [list, setList] = useState(null);
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.admin.listStaff(token).then(setList).catch(() => setList([])).finally(() => onChanged?.()), [token, onChanged]);
  useEffect(() => { load(); }, [load]);

  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.admin.addStaff(token, name, pin);
      toast(`${name.trim()} added. Give them the temporary PIN; they choose their own at first login.`);
      setName(''); setPin(''); load();
    } catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-[1fr_9rem_auto] gap-3 items-end">
        <div><label className="label">Staff name</label><input className="field" value={name} maxLength={40} placeholder="e.g. Mrs Adebayo" onChange={(e) => setName(e.target.value)} /></div>
        <div><label className="label">Temporary PIN</label><input className="field tracking-[0.5em] text-center" type="password" inputMode="numeric" placeholder="4 digits" value={pin} onChange={digits(setPin)} /></div>
        <button className="btn-navy" disabled={busy || !name.trim() || pin.length !== 4}>Add staff</button>
      </form>
      <p className="text-xs text-mute -mt-1">Each person logs in with their own PIN and sees "Welcome, name". The temporary PIN cannot be 0000 or one already in use. Every entry records who logged it.</p>
      {!list ? <p className="text-sm text-mute">Loading...</p> : !list.length ? <p className="text-sm text-mute">No staff yet.</p> : (
        <ul className="divide-y divide-navy-800/10 border border-navy-800/10 rounded-xl px-3">
          {list.map((st) => <StaffRow key={st.id} st={st} onChanged={load} />)}
        </ul>
      )}
    </div>
  );
}

const ACTION_LABEL = {
  edit: 'Edited entry', delete: 'Deleted entry', pin_reset: 'Staff PIN reset', staff_add: 'Staff added', staff_rename: 'Staff renamed', staff_remove: 'Staff removed', staff_restore: 'Staff restored', admin_pin_change: 'Admin PIN changed',
  rates_change: 'Rates changed', restore: 'Backup restored',
  handover: 'Funds handed over', handover_undo: 'Handover undone', expense_delete: 'Deleted expense',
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
  if (a.action === 'restore') return `${n.entries_added} entries added${n.expenses_added ? `, ${n.expenses_added} expenses added` : ''}`;
  if (a.action === 'handover') return `${fmtDateShort(String(n.from_date))} to ${fmtDateShort(String(n.to_date))}: ${naira(n.amount)} (${n.staff_name || 'unknown'})`;
  if (a.action === 'handover_undo') return `${fmtDateShort(String(b.from_date))} to ${fmtDateShort(String(b.to_date))}: ${naira(b.amount)} counts as available again`;
  if (a.action === 'expense_delete') return `${naira(b.amount)}, ${b.description}, ${fmtDateShort(String(b.expense_date))}`;
  if (a.action === 'staff_add' || a.action === 'staff_remove' || a.action === 'staff_restore') return n.name || '';
  if (a.action === 'staff_rename') return `${b.name} to ${n.name}`;
  if (a.action === 'pin_reset') return n.name ? `${n.name} (temporary PIN set)` : '';
  return '';
}

function Audit({ refreshKey }) {
  const { token } = useSession();
  const [rows, setRows] = useState(null);
  useEffect(() => { api.admin.audit(token).then(setRows).catch(() => setRows([])); }, [token, refreshKey]);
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

function Handovers({ onChanged }) {
  const { token } = useSession();
  const toast = useToast();
  const [list, setList] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const load = useCallback(() => api.listHandovers(token, 30).then(setList).catch(() => setList([])), [token]);
  useEffect(() => { load(); }, [load]);
  const undo = async (h) => {
    try { await api.admin.undoHandover(token, h.id); toast('Handover undone. Those days count as available again.'); setConfirmId(null); load(); onChanged?.(); }
    catch (e) { toast(e.message, 'err'); }
  };
  if (!list) return <p className="text-sm text-mute">Loading...</p>;
  if (!list.length) return <p className="text-sm text-mute">No funds have been handed over yet.</p>;
  return (
    <ul className="divide-y divide-navy-800/10 border border-navy-800/10 rounded-xl px-3">
      {list.map((h) => (
        <li key={h.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-bold text-navy-900">{fmtDateShort(String(h.from_date))} to {fmtDateShort(String(h.to_date))}: {naira(h.amount)}</div>
            <div className="text-xs text-mute">By {h.staff_name || 'unknown'} &middot; {fmtDateTime(h.created_at)} &middot; {h.entry_count} entries, {h.expense_count} expenses{h.note ? ` · ${h.note}` : ''}</div>
          </div>
          {confirmId === h.id ? (
            <div className="flex gap-1.5">
              <button className="btn-danger btn-sm" onClick={() => undo(h)}>Yes, undo</button>
              <button className="btn-ghost btn-sm" onClick={() => setConfirmId(null)}>Cancel</button>
            </div>
          ) : <button className="btn-ghost btn-sm" onClick={() => setConfirmId(h.id)}>Undo handover</button>}
        </li>
      ))}
    </ul>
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
      toast(`Restore done. ${r.entries_added} missing entries${r.expenses_added ? ` and ${r.expenses_added} expenses` : ''} added.`);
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
  const [auditKey, setAuditKey] = useState(0);
  const bumpAudit = useCallback(() => setAuditKey((k) => k + 1), []);
  useEffect(() => { api.getRates().then(setRates).catch(() => {}); }, []);

  return (
    <div className="pb-16">
      <Header right={<Link to="/" className="btn-ghost btn-sm !py-2.5 !text-navy-900">Staff app</Link>} />
      <main className="mx-auto max-w-3xl px-4 -mt-7 space-y-4">

        <Section title="Staff" hint="Add the people who use the app. Each has their own PIN and is welcomed by name.">
          <StaffManager onChanged={bumpAudit} />
        </Section>

        <Section title="Admin PIN"><ChangeAdminPin /></Section>
        <Section title="Pricing rules" hint="New rates apply to new entries only. Old entries keep the price they were saved with.">
          <RatesForm key={JSON.stringify(rates)} rates={rates} onSaved={setRates} />
        </Section>
        <Section title="Handovers" hint="Funds handed over by staff. Undoing one makes its entries and expenses editable and available again."><Handovers onChanged={bumpAudit} /></Section>
        <Section title="Export and backup"><Backups /></Section>
        <Section title="Audit trail" hint="Every edit and delete, with what changed and when."><Audit refreshKey={auditKey} /></Section>
      </main>
    </div>
  );
}
