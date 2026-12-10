import React, { useCallback, useEffect, useState } from 'react';
import { api, configured } from '../lib/api.js';
import { DEFAULT_RATES } from '../lib/pricing.js';
import { endOfDayISO, naira, startOfDayISO, ymd } from '../lib/format.js';
import { summarise, summariseExpenses } from '../lib/summary.js';
import { useSession } from '../lib/session.jsx';
import Header from '../components/Header.jsx';
import EntryForm from '../components/EntryForm.jsx';
import CombinedForm from '../components/CombinedForm.jsx';
import BalanceCard from '../components/BalanceCard.jsx';
import Expenses from '../components/Expenses.jsx';
import PendingJobs from '../components/PendingJobs.jsx';
import Records from '../components/Records.jsx';
import Summary from '../components/Summary.jsx';

const MODES = [['print', 'Printing'], ['photocopy', 'Photocopy'], ['both', 'Both']];
const TABS = [['entry', 'Entry'], ['records', 'Records'], ['pending', 'Pending'], ['expenses', 'Expenses'], ['summary', 'Summary']];

function ModeSwitch({ value, onChange }) {
  return (
    <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white border border-navy-800/10 p-1 shadow-sm" role="tablist" aria-label="Service">
      {MODES.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={`rounded-xl py-3.5 text-base font-extrabold transition ${value === k ? 'bg-navy-800 text-white shadow-md' : 'text-navy-800 hover:bg-navy-50'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function TabBar({ value, onChange, badges = {} }) {
  return (
    <div className="flex gap-5 sm:gap-8 border-b border-navy-800/10 overflow-x-auto" role="tablist" aria-label="Section">
      {TABS.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={`py-3 text-[15px] font-bold whitespace-nowrap border-b-[3px] -mb-px transition ${value === k ? 'border-navy-800 text-navy-800' : 'border-transparent text-mute hover:text-navy-800'}`}>
          {label}
          {badges[k] > 0 && <span className="ml-1.5 inline-grid place-items-center min-w-[20px] h-5 rounded-full bg-gold-500 text-ink text-[11px] font-extrabold px-1.5">{badges[k]}</span>}
        </button>
      ))}
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-2xl bg-navy-50 px-3 py-2.5">
      <div className="text-[11px] font-bold text-mute">{label}</div>
      <div className="text-base font-extrabold text-navy-900">{value}</div>
    </div>
  );
}

export default function StaffApp() {
  const { token } = useSession();
  const [rates, setRates] = useState(DEFAULT_RATES); // read-only here; edited in the Admin area
  const [mode, setMode] = useState('print');     // print | photocopy | both
  const [tab, setTab] = useState('entry');       // entry | records | expenses | summary
  const [refresh, setRefresh] = useState(0);
  const [today, setToday] = useState(null);
  const [pendingCount, setPendingCount] = useState(0);

  // Printing / Photocopy / Both only matter for Entry and Records. If the person is on a tab
  // that is not about one service (Expenses, Summary), switching service goes back to Entry.
  const changeMode = (m) => {
    setMode(m);
    if (tab !== 'entry' && tab !== 'records') setTab('entry');
  };

  const bump = useCallback(() => setRefresh((n) => n + 1), []);

  useEffect(() => {
    if (!configured) return;
    api.getRates().then(setRates).catch(() => {});
  }, []);

  // Daily automatic backup (once per day, on the first login of the day).
  useEffect(() => { api.dailyBackup(token).catch(() => {}); }, [token]);

  // Today's running total on the home screen (entries by time, expenses by their date).
  useEffect(() => {
    const d = ymd();
    Promise.all([
      api.listEntries(token, startOfDayISO(d), endOfDayISO(d)),
      api.listExpenses(token, d, d).catch(() => []),
    ]).then(([rows, exp]) => setToday({ ...summarise(rows || []), spent: summariseExpenses(exp || []).total })).catch(() => {});
  }, [token, refresh]);

  useEffect(() => { api.pendingSummary(token).then((r) => setPendingCount(Number(r.count) || 0)).catch(() => setPendingCount(0)); }, [token, refresh]);

  const heading = mode === 'print' ? 'New printing entry' : mode === 'photocopy' ? 'New photocopy entry' : 'Printing and photocopy together';

  return (
    <div className="pb-16">
      <Header />
      <main className="mx-auto max-w-5xl px-4 -mt-7 space-y-4">
        <BalanceCard refreshKey={refresh} onChanged={bump} />

        {today && (
          <section className="card p-4" aria-label="Today so far">
            <div className="flex items-baseline justify-between">
              <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-mute">Today so far</div>
              <div className="text-2xl font-black text-navy-900">{naira(today.grand)}</div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Stat label="Printing" value={naira(today.print.amount)} />
              <Stat label="Photocopy" value={naira(today.photocopy.amount)} />
              <Stat label="Waste" value={today.waste} />
              <Stat label="Cash" value={naira(today.cash)} />
              <Stat label="Transfer" value={naira(today.transfer)} />
              <Stat label="Expenses" value={naira(today.spent)} />
            </div>
          </section>
        )}

        <ModeSwitch value={mode} onChange={changeMode} />
        <TabBar value={tab} onChange={setTab} badges={{ pending: pendingCount }} />

        <div>
          {tab === 'entry' && (
            <>
              {mode === 'both'
                ? <CombinedForm title={heading} rates={rates} onSaved={bump} />
                : <EntryForm key={mode} title={heading} type={mode} rates={rates} onSaved={bump} />}
            </>
          )}
          {tab === 'records' && <Records key={mode} type={mode === 'both' ? 'all' : mode} rates={rates} refreshKey={refresh} onChanged={bump} />}
          {tab === 'pending' && <PendingJobs refreshKey={refresh} onChanged={bump} />}
          {tab === 'expenses' && <Expenses refreshKey={refresh} onChanged={bump} />}
          {tab === 'summary' && <Summary refreshKey={refresh} />}
        </div>
      </main>
      <p className="mt-8 text-center text-[11px] font-semibold text-mute/70">Reprography Center &middot; design v2</p>
    </div>
  );
}
