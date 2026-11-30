import React, { useCallback, useEffect, useState } from 'react';
import { api, configured } from '../lib/api.js';
import { DEFAULT_RATES } from '../lib/pricing.js';
import { endOfDayISO, naira, startOfDayISO, ymd } from '../lib/format.js';
import { summarise } from '../lib/summary.js';
import { useSession } from '../lib/session.jsx';
import Header from '../components/Header.jsx';
import PricingBar from '../components/PricingBar.jsx';
import EntryForm from '../components/EntryForm.jsx';
import Records from '../components/Records.jsx';
import Summary from '../components/Summary.jsx';

function Tabs({ items, value, onChange, big }) {
  return (
    <div className={`grid gap-2 ${big ? 'grid-cols-2' : 'grid-cols-3'}`} role="tablist">
      {items.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={`rounded-xl font-extrabold transition ${big ? 'py-4 text-lg' : 'py-3 text-sm'} ${value === k
            ? (big ? 'bg-navy-800 text-white shadow-md' : 'bg-navy-100 text-navy-800 ring-2 ring-navy-800/30')
            : 'bg-white text-navy-800 border border-navy-800/15'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

export default function StaffApp() {
  const { token } = useSession();
  const [rates, setRates] = useState(DEFAULT_RATES);
  const [mode, setMode] = useState('print');     // print | photocopy
  const [tab, setTab] = useState('entry');       // entry | records | summary
  const [refresh, setRefresh] = useState(0);
  const [today, setToday] = useState(null);

  const bump = useCallback(() => setRefresh((n) => n + 1), []);

  useEffect(() => {
    if (!configured) return;
    api.getRates().then(setRates).catch(() => {});
  }, []);

  // Daily automatic backup (once per day, on the first login of the day).
  useEffect(() => { api.dailyBackup(token).catch(() => {}); }, [token]);

  // Today's running total on the home screen.
  useEffect(() => {
    const d = ymd();
    api.listEntries(token, startOfDayISO(d), endOfDayISO(d)).then((rows) => setToday(summarise(rows || []))).catch(() => {});
  }, [token, refresh]);

  const isPrint = mode === 'print';

  return (
    <div className="pb-16">
      <Header />
      <main className="mx-auto max-w-5xl px-4">
        <PricingBar rates={rates} onRatesChange={setRates} />

        {today && (
          <div className="mt-4 rounded-2xl p-4 text-white flex items-center justify-between" style={{ background: 'linear-gradient(135deg,#0D1B6E,#2A4FCF)' }}>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/70">Today so far</div>
              <div className="text-xs text-white/80 mt-0.5">
                Printing {naira(today.print.amount)} &middot; Photocopy {naira(today.photocopy.amount)} &middot; Waste {today.waste}
                <span className="block">Cash {naira(today.cash)} &middot; Transfer {naira(today.transfer)}</span>
              </div>
            </div>
            <div className="font-serif text-2xl sm:text-3xl font-black text-gold-500">{naira(today.grand)}</div>
          </div>
        )}

        <div className="mt-4">
          <Tabs big items={[['print', 'Printing'], ['photocopy', 'Photocopy']]} value={mode} onChange={setMode} />
        </div>
        <div className="mt-3">
          <Tabs items={[['entry', 'Entry'], ['records', 'Records'], ['summary', 'Summary']]} value={tab} onChange={setTab} />
        </div>

        <div className="mt-4">
          {tab === 'entry' && (
            <>
              <h2 className="h-serif text-xl mb-3">New {isPrint ? 'printing' : 'photocopy'} entry</h2>
              <EntryForm key={mode} type={mode} rates={rates} onSaved={bump} />
            </>
          )}
          {tab === 'records' && <Records key={mode} type={mode} rates={rates} refreshKey={refresh} onChanged={bump} />}
          {tab === 'summary' && <Summary refreshKey={refresh} />}
        </div>
      </main>
    </div>
  );
}
