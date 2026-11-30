import React from 'react';
import { ymd } from '../lib/format.js';

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return ymd(new Date(y, m - 1, d + n));
}

export default function DateRange({ from, to, onChange }) {
  const today = ymd();
  const preset = (a, b) => onChange({ from: a, to: b });
  const [y, m] = today.split('-').map(Number);
  const monthStart = ymd(new Date(y, m - 1, 1));
  const dow = (new Date().getDay() + 6) % 7; // Monday = 0
  const weekStart = addDays(today, -dow);
  const chip = (label, a, b) => (
    <button type="button" onClick={() => preset(a, b)}
      className={`btn-sm rounded-full border font-bold ${from === a && to === b ? 'bg-navy-800 text-white border-navy-800' : 'bg-white text-navy-800 border-navy-800/20'}`}>
      {label}
    </button>
  );
  return (
    <div className="card p-4 space-y-3">
      <div className="flex flex-wrap gap-2">
        {chip('Today', today, today)}
        {chip('Yesterday', addDays(today, -1), addDays(today, -1))}
        {chip('This week', weekStart, today)}
        {chip('This month', monthStart, today)}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">From</label>
          <input type="date" className="field !text-base" value={from} max={to}
            onChange={(e) => e.target.value && onChange({ from: e.target.value, to: e.target.value > to ? e.target.value : to })} />
        </div>
        <div>
          <label className="label">To</label>
          <input type="date" className="field !text-base" value={to} min={from}
            onChange={(e) => e.target.value && onChange({ from: e.target.value < from ? e.target.value : from, to: e.target.value })} />
        </div>
      </div>
    </div>
  );
}
