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
import { jobAmount, jobText } from '../components/PendingJobs.jsx';

function Section({ title, children, hint }) {
  return (
    <section className="card p-5">
      <h2 className="text-lg font-extrabold tracking-tight text-ink">{title}</h2>
      {hint && <p className="text-[13px] text-mute mt-1 leading-snug">{hint}</p>}
      <div className="mt-4">{children}</div>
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
    <form onSubmit={save} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="pin-a">New PIN</label><input id="pin-a" className="field tracking-[0.5em]" type="password" inputMode="numeric" value={a} onChange={d(setA)} /></div>
        <div><label className="label" htmlFor="pin-b">Repeat PIN</label><input id="pin-b" className="field tracking-[0.5em]" type="password" inputMode="numeric" value={b} onChange={d(setB)} /></div>
      </div>
      <button className="btn-navy w-full !py-4" disabled={busy || a.length !== 4 || b.length !== 4}>Change admin PIN</button>
    </form>
  );
}

// 4-digit temporary PIN input (digits only).
const digits = (set) => (e) => set(e.target.value.replace(/\D/g, '').slice(0, 4));

const panelBtn = 'h-10 rounded-xl border border-navy-800/20 bg-white text-navy-800 text-sm font-semibold active:scale-95 transition';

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
  const entries = Number(st.entry_count);
  return (
    <li className={`rounded-2xl bg-navy-50 p-4 ${st.active ? '' : 'opacity-70'}`}>
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 shrink-0 rounded-full bg-navy-100 text-navy-800 font-bold grid place-items-center" aria-hidden="true">
          {(st.name || '?').trim().charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <div className="font-bold text-ink truncate">{st.name}{!st.active && <span className="ml-2 text-xs font-bold text-mute">(removed)</span>}</div>
          <div className="text-xs text-mute">
            {st.active ? (st.pin_changed ? 'PIN set' : 'Has not set their own PIN yet') : 'Cannot log in'} {'\u00B7'} {entries} {entries === 1 ? 'entry' : 'entries'}
          </div>
        </div>
      </div>

      {!mode && (st.active ? (
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button className={panelBtn} onClick={() => setMode('rename')}>Rename</button>
          <button className={panelBtn} onClick={() => setMode('reset')}>Reset PIN</button>
          <button className={`${panelBtn} !text-red-700 !border-red-200`} onClick={() => setMode('remove')}>Remove</button>
        </div>
      ) : (
        <button className={`${panelBtn} mt-3 w-full`} disabled={busy} onClick={() => run(() => api.admin.setStaffActive(token, st.id, true), `${st.name} restored.`)}>Restore</button>
      ))}

      {mode === 'rename' && (
        <form className="mt-3 flex flex-wrap gap-2 items-center" onSubmit={(e) => { e.preventDefault(); run(() => api.admin.renameStaff(token, st.id, name), 'Name updated.'); }}>
          <input className="field !text-base !py-2.5 !w-auto flex-1 min-w-[160px]" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
          <button className="btn-navy btn-sm" disabled={busy || !name.trim()}>Save</button>
          <button type="button" className="btn-ghost btn-sm" onClick={close}>Cancel</button>
        </form>
      )}
      {mode === 'reset' && (
        <form className="mt-3 flex flex-wrap gap-2 items-center" onSubmit={(e) => { e.preventDefault(); run(() => api.admin.resetStaffPin(token, st.id, pin), `PIN reset. ${st.name} must choose a new one at next login.`); }}>
          <input className="field !text-base !py-2.5 !w-32 tracking-[0.5em] text-center" type="password" inputMode="numeric" placeholder="Temp PIN" value={pin} onChange={digits(setPin)} autoFocus />
          <button className="btn-navy btn-sm" disabled={busy || pin.length !== 4}>Set temporary PIN</button>
          <button type="button" className="btn-ghost btn-sm" onClick={close}>Cancel</button>
          <p className="basis-full text-xs text-mute">Tell {st.name} this PIN. They will be asked to choose their own when they log in.</p>
        </form>
      )}
      {mode === 'remove' && (
        <div className="mt-3 flex flex-wrap gap-2 items-center">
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
    <div className="space-y-5">
      {/* The people who already have access come first, then the form to add another */}
      {!list ? <p className="text-sm text-mute">Loading...</p> : !list.length ? <p className="text-sm text-mute">No staff yet.</p> : (
        <ul className="space-y-3">
          {list.map((st) => <StaffRow key={st.id} st={st} onChanged={load} />)}
        </ul>
      )}
      <form onSubmit={add} className="space-y-3">
        <label className="label" htmlFor="st-name">Add staff</label>
        <input id="st-name" className="field !text-base" value={name} maxLength={40} placeholder="e.g. Mrs Adebayo" onChange={(e) => setName(e.target.value)} />
        <input className={`field !text-base ${pin ? 'tracking-[0.5em]' : ''}`} type="password" inputMode="numeric" placeholder="Temporary 4-digit PIN" aria-label="Temporary 4-digit PIN" value={pin} onChange={digits(setPin)} />
        <button className="btn-navy w-full !py-4" disabled={busy || !name.trim() || pin.length !== 4}>Add staff</button>
        <p className="text-xs text-mute">Temporary PIN cannot be 0000 or one already in use.</p>
      </form>
    </div>
  );
}

const ACTION_LABEL = {
  edit: 'Edited entry', delete: 'Deleted entry', pin_reset: 'Staff PIN reset', staff_add: 'Staff added', staff_rename: 'Staff renamed', staff_remove: 'Staff removed', staff_restore: 'Staff restored', admin_pin_change: 'Admin PIN changed',
  rates_change: 'Rates changed', restore: 'Backup restored',
  pending_cancel: 'Pending job cancelled', to_pending: 'Moved back to pending', handover: 'Funds handed over', handover_undo: 'Handover undone', expense_delete: 'Deleted expense',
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
  if (a.action === 'to_pending') return `${n.customer_name}: ${naira(Number(n.print_price) + Number(n.copy_price))} moved out of the records back to pending`;
  if (a.action === 'pending_cancel') return `${b.customer_name}: ${naira(Number(b.print_price) + Number(b.copy_price))} returned. ${n.reason || 'No reason'}${n.by ? ` (cancelled by ${n.by})` : ''}`;
  if (a.action === 'handover') return `${fmtDateShort(String(n.from_date))} to ${fmtDateShort(String(n.to_date))}: ${naira(n.amount)} (${n.staff_name || 'unknown'})`;
  if (a.action === 'handover_undo') return `${fmtDateShort(String(b.from_date))} to ${fmtDateShort(String(b.to_date))}: ${naira(b.amount)} counts as available again`;
  if (a.action === 'expense_delete') return `${naira(b.amount)}, ${b.description}, ${fmtDateShort(String(b.expense_date))}`;
  if (a.action === 'staff_add' || a.action === 'staff_remove' || a.action === 'staff_restore') return n.name || '';
  if (a.action === 'staff_rename') return `${b.name} to ${n.name}`;
  if (a.action === 'pin_reset') return n.name ? `${n.name} (temporary PIN set)` : '';
  return '';
}

const pillOf = (action) => (action === 'delete' || action === 'expense_delete' || action === 'pending_cancel' ? 'bg-red-50 text-red-700'
  : action === 'edit' ? 'bg-navy-100 text-navy-800' : 'bg-gold-100 text-[#6B4800]');
const auditTime = (iso) => new Date(iso).toLocaleString('en-NG', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

function Audit({ refreshKey }) {
  const { token } = useSession();
  const [rows, setRows] = useState(null);
  useEffect(() => { api.admin.audit(token).then(setRows).catch(() => setRows([])); }, [token, refreshKey]);
  if (!rows) return <p className="text-sm text-mute">Loading...</p>;
  if (!rows.length) return <p className="text-sm text-mute">Nothing has been edited or deleted yet.</p>;
  return (
    <ul>
      {rows.map((a) => (
        <li key={a.id} className="flex items-start gap-3 py-3 border-t border-navy-800/10 first:border-t-0">
          <span className="w-[84px] shrink-0 text-xs text-mute leading-snug">{auditTime(a.created_at)}</span>
          <div className="min-w-0 flex-1">
            <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${pillOf(a.action)}`}>{ACTION_LABEL[a.action] || a.action}</span>
            {describe(a) && <p className="mt-1.5 text-[13px] leading-snug break-words">{describe(a)}</p>}
          </div>
        </li>
      ))}
    </ul>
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
    <ul className="space-y-3">
      {list.map((h) => (
        <li key={h.id} className="rounded-2xl bg-navy-50 p-4 flex flex-wrap items-center justify-between gap-2">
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

function PendingAdmin({ onChanged }) {
  const { token } = useSession();
  const toast = useToast();
  const [list, setList] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [reason, setReason] = useState('');
  const load = useCallback(() => api.listPending(token, 'pending').then(setList).catch(() => setList([])), [token]);
  useEffect(() => { load(); }, [load]);
  const cancel = async (j) => {
    try { await api.cancelPending(token, j.id, reason); toast(`${j.customer_name}'s pending job was cancelled. Return ${naira(jobAmount(j))} to them.`); setOpenId(null); setReason(''); load(); onChanged?.(); }
    catch (e) { toast(e.message, 'err'); }
  };
  if (!list) return <p className="text-sm text-mute">Loading...</p>;
  if (!list.length) return <p className="text-sm text-mute">No jobs are waiting.</p>;
  return (
    <ul className="space-y-3">
      {list.map((j) => (
        <li key={j.id} className="rounded-2xl bg-navy-50 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-bold text-ink break-words">{j.customer_name}</div>
              <div className="text-xs text-mute">{jobText(j)} &middot; paid {fmtDateTime(j.received_at)}{j.received_by ? ` · by ${j.received_by}` : ''}</div>
            </div>
            <b className="text-navy-900 shrink-0">{naira(jobAmount(j))}</b>
          </div>
          {openId === j.id ? (
            <div className="mt-3 space-y-2">
              <label className="label" htmlFor={`rs-${j.id}`}>Reason for cancelling</label>
              <input id={`rs-${j.id}`} className="field !text-base !py-2.5" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer asked for a refund" autoFocus />
              <div className="flex gap-2">
                <button className="btn-danger btn-sm" disabled={reason.trim().length < 3} onClick={() => cancel(j)}>Cancel job and return money</button>
                <button className="btn-ghost btn-sm" onClick={() => { setOpenId(null); setReason(''); }}>Keep</button>
              </div>
            </div>
          ) : <button className={`${panelBtn} mt-3 w-full !text-red-700 !border-red-200`} onClick={() => { setOpenId(j.id); setReason(''); }}>Cancel this job</button>}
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
      toast(`Restore done. ${r.entries_added} missing entries${r.expenses_added ? `, ${r.expenses_added} expenses` : ''}${r.pending_added ? `, ${r.pending_added} pending jobs` : ''} added.`);
    } catch (e) { toast(e.message || 'Could not restore.', 'err'); }
  };
  const dlDaily = async (b) => {
    try { downloadBlob(JSON.stringify(await api.admin.getBackup(token, b.id), null, 2), `reprography_daily_${b.backup_day}.json`, 'application/json'); }
    catch (e) { toast(e.message, 'err'); }
  };

  return (
    <div>
      <div className="flex gap-2">
        <button className="btn-navy flex-[1.4] !py-3" onClick={exportAll}>Download backup</button>
        <button className="btn-ghost flex-1 !py-3" onClick={() => fileRef.current?.click()}>Restore</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) restoreFile(f); e.target.value = ''; }} />
      </div>
      <div className="label mt-5">Daily backups &middot; last 60 days</div>
      {!list.length ? <p className="text-sm text-mute">The first one is created the next time staff log in.</p> : (
        <ul className="max-h-72 overflow-y-auto">
          {list.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-2.5 border-t border-navy-800/10">
              <span className="text-sm"><b>{fmtDateShort(b.backup_day)}</b> <span className="text-mute">&middot; {b.entry_count} entries</span></span>
              <button className="btn-ghost btn-sm" onClick={() => dlDaily(b)}>Download</button>
            </li>
          ))}
        </ul>
      )}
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

        <Section title="Staff" hint="Each person logs in with their own PIN and is welcomed by name. Every entry records who logged it.">
          <StaffManager onChanged={bumpAudit} />
        </Section>

        <Section title="Admin PIN" hint="Change the PIN that unlocks this area."><ChangeAdminPin /></Section>
        <Section title="Pricing rules" hint="New rates apply to new entries only. Old entries keep the price they were saved with.">
          <RatesForm key={JSON.stringify(rates)} rates={rates} onSaved={setRates} />
        </Section>
        <Section title="Handovers" hint="Funds handed over by staff. Undoing one makes its entries and expenses editable and available again."><Handovers onChanged={bumpAudit} /></Section>
        <Section title="Pending jobs" hint="Money paid in advance for jobs not done yet. Staff can cancel one from their Pending tab (a reason is required); you can cancel here too."><PendingAdmin onChanged={bumpAudit} /></Section>
        <Section title="Export and backup" hint="Restore only adds missing entries. It never overwrites or deletes existing records."><Backups /></Section>
        <Section title="Audit trail" hint="Every edit and delete, with what changed and when."><Audit refreshKey={auditKey} /></Section>
      </main>
    </div>
  );
}
