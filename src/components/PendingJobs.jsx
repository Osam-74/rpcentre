import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { fmtDateTime, naira } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import { useToast } from './Toast.jsx';

export const jobAmount = (j) => Number(j.print_price) + Number(j.copy_price);
export const jobText = (j) => [
  j.print_qty > 0 ? `${j.print_qty} ${j.print_qty === 1 ? 'page' : 'pages'} printing` : '',
  j.copy_qty > 0 ? `${j.copy_qty} ${j.copy_qty === 1 ? 'copy' : 'copies'} photocopy` : '',
].filter(Boolean).join(' + ');
const daysWaiting = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));

const pay = (m) => (
  <span className={`rounded-full text-xs font-bold px-2 py-0.5 ${m === 'transfer' ? 'bg-navy-100 text-navy-800' : 'bg-emerald-50 text-emerald-700'}`}>{m === 'transfer' ? 'Transfer' : 'Cash'}</span>
);

// Staff view: jobs paid in advance and waiting. "Mark as done" moves the money into the main balance.
export default function PendingJobs({ refreshKey, onChanged }) {
  const { token, lock } = useSession();
  const toast = useToast();
  const [jobs, setJobs] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [cancelId, setCancelId] = useState(null);
  const [reason, setReason] = useState('');
  const [pw, setPw] = useState(''); const [cw, setCw] = useState('');
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState(null);

  const load = useCallback(async () => {
    try { setJobs((await api.listPending(token, 'pending')) || []); }
    catch (e) { if (e.code === 'SESSION_EXPIRED') lock(); else setJobs([]); }
  }, [token, lock]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const loadRecent = async () => {
    try {
      const [done, cancelled] = await Promise.all([api.listPending(token, 'done'), api.listPending(token, 'cancelled')]);
      setRecent([...(done || []), ...(cancelled || [])].sort((a, b) => new Date(b.completed_at || b.cancelled_at) - new Date(a.completed_at || a.cancelled_at)).slice(0, 30));
    } catch (e) { toast(e.message, 'err'); }
  };

  const open = (j) => { setOpenId(j.id); setCancelId(null); setPw(''); setCw(''); };
  const cancel = async (j) => {
    setBusy(true);
    try {
      await api.cancelPending(token, j.id, reason);
      toast(`Cancelled. Return ${naira(jobAmount(j))} to ${j.customer_name}. It is not counted anywhere.`);
      setCancelId(null); setReason(''); load(); if (recent) loadRecent(); onChanged?.();
    } catch (e) { toast(e.message, 'err'); load(); } finally { setBusy(false); }
  };
  const done = async (j) => {
    setBusy(true);
    try {
      await api.completePending(token, j.id, Math.floor(Number(pw)) || 0, Math.floor(Number(cw)) || 0);
      toast(`Done for ${j.customer_name}. ${naira(jobAmount(j))} is now in the balance.`);
      setOpenId(null); load(); if (recent) loadRecent(); onChanged?.();
    } catch (e) { toast(e.message, 'err'); load(); } finally { setBusy(false); }
  };

  const held = (jobs || []).reduce((n, j) => n + jobAmount(j), 0);

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-mute">Held for pending jobs</div>
        <div className="text-3xl font-black tracking-tight text-navy-900">{naira(held)}</div>
        <p className="text-xs text-mute mt-1">{jobs ? `${jobs.length} job(s) paid in advance, not done yet.` : 'Loading...'} This money is not in the balance, Summary or reports until the job is marked done.</p>
      </div>

      {jobs && jobs.length === 0 && <div className="card p-8 text-center text-sm text-mute">No pending jobs. To add one, tick "Paid in advance" on the Entry form.</div>}

      {(jobs || []).map((j) => {
        const wait = daysWaiting(j.received_at);
        return (
          <div key={j.id} className="card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-extrabold text-ink text-lg break-words">{j.customer_name}</div>
                <div className="text-sm font-semibold text-navy-800">{jobText(j)}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xl font-black text-navy-900">{naira(jobAmount(j))}</div>
                <div className="mt-1">{pay(j.payment_mode)}</div>
              </div>
            </div>
            <div className="mt-2 text-xs text-mute">
              Paid {fmtDateTime(j.received_at)}{j.received_by ? ` · taken by ${j.received_by}` : ''}
              <span className={`ml-2 font-bold ${wait >= 7 ? 'text-red-600' : ''}`}>{wait === 0 ? 'today' : `waiting ${wait} day${wait === 1 ? '' : 's'}`}</span>
            </div>
            {j.note && <div className="mt-1 text-xs text-mute break-words">{j.note}</div>}

            {openId === j.id ? (
              <div className="mt-3 rounded-2xl bg-navy-50 p-4 space-y-3">
                <p className="text-sm font-bold text-ink">Mark as done? {naira(jobAmount(j))} will be added to the balance today.</p>
                <div className="grid grid-cols-2 gap-3">
                  {j.print_qty > 0 && (
                    <div><label className="label" htmlFor={`pw-${j.id}`}>Printing waste</label>
                      <input id={`pw-${j.id}`} className="field !text-base !py-2.5" inputMode="numeric" placeholder="0" value={pw} onChange={(e) => setPw(e.target.value.replace(/\D/g, '').slice(0, 5))} /></div>
                  )}
                  {j.copy_qty > 0 && (
                    <div><label className="label" htmlFor={`cw-${j.id}`}>Photocopy waste</label>
                      <input id={`cw-${j.id}`} className="field !text-base !py-2.5" inputMode="numeric" placeholder="0" value={cw} onChange={(e) => setCw(e.target.value.replace(/\D/g, '').slice(0, 5))} /></div>
                  )}
                </div>
                <div className="flex gap-2">
                  <button className="btn-gold flex-1" disabled={busy} onClick={() => done(j)}>{busy ? 'Saving...' : 'Yes, job is done'}</button>
                  <button className="btn-ghost" onClick={() => setOpenId(null)}>Not yet</button>
                </div>
              </div>
            ) : cancelId === j.id ? (
              <div className="mt-3 rounded-2xl bg-red-50 border border-red-200 p-4 space-y-3">
                <p className="text-sm font-bold text-ink">Cancel this job? {naira(jobAmount(j))} must be returned to the customer. It will not be counted in any record or report.</p>
                <div>
                  <label className="label" htmlFor={`rs-${j.id}`}>Reason for cancelling</label>
                  <input id={`rs-${j.id}`} className="field !text-base !py-2.5" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer asked for a refund" autoFocus />
                </div>
                <div className="flex gap-2">
                  <button className="btn-danger flex-1" disabled={busy || reason.trim().length < 3} onClick={() => cancel(j)}>{busy ? 'Saving...' : 'Yes, cancel job'}</button>
                  <button className="btn-ghost" onClick={() => { setCancelId(null); setReason(''); }}>Keep</button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex gap-2">
                <button className="btn-navy flex-1 !py-3" onClick={() => open(j)}>Mark as done</button>
                <button className="btn rounded-2xl bg-red-50 text-red-700 border border-red-200 !px-5" onClick={() => { setCancelId(j.id); setOpenId(null); setReason(''); }}>Cancel</button>
              </div>
            )}
          </div>
        );
      })}

      <div className="card p-4">
        {!recent ? (
          <button className="btn-ghost btn-sm" onClick={loadRecent}>Show recently completed and cancelled</button>
        ) : (
          <>
            <div className="h-serif text-lg mb-2">Recent</div>
            {recent.length === 0 && <p className="text-sm text-mute">Nothing yet.</p>}
            <ul className="divide-y divide-navy-800/10">
              {recent.map((j) => (
                <li key={j.id} className="py-2.5 flex items-start justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-bold break-words">{j.customer_name} <span className="font-normal text-mute">· {jobText(j)}</span></div>
                    <div className="text-xs text-mute">
                      {j.status === 'done' ? `Done ${fmtDateTime(j.completed_at)} by ${j.completed_by || 'unknown'}` : `Cancelled ${fmtDateTime(j.cancelled_at)}: ${j.cancel_reason || ''}`}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <b className={j.status === 'cancelled' ? 'text-red-700 line-through' : 'text-navy-900'}>{naira(jobAmount(j))}</b>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
