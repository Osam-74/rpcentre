import React from 'react';

// "Paid in advance, job not done yet": the entry is saved as a pending job instead of a normal entry.
export default function AdvanceBox({ on, onChange, name, onName }) {
  return (
    <div className={`rounded-2xl border p-4 transition ${on ? 'border-gold-600/60 bg-gold-100/70' : 'border-navy-800/15 bg-white'}`}>
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[#0B1B5E]" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <span>
          <b className="text-ink">Paid in advance, job not done yet</b>
          <span className="block text-xs text-mute mt-0.5">The money is held aside and only joins the balance when you mark the job done in the Pending tab.</span>
        </span>
      </label>
      {on && (
        <div className="mt-3">
          <label className="label" htmlFor="adv-name">Customer or representative name</label>
          <input id="adv-name" className="field !text-base" value={name} maxLength={60} onChange={(e) => onName(e.target.value)} placeholder="e.g. Chidi (Law 200)" />
        </div>
      )}
    </div>
  );
}
