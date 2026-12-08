import React from 'react';

// Cash / Transfer choice. Big, tap-friendly, always one selected.
export default function PaySelect({ value, onChange, label = 'Payment mode' }) {
  return (
    <div>
      <label className="label">{label}</label>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={label}>
        {[['cash', 'Cash'], ['transfer', 'Transfer']].map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}
            className={`rounded-2xl py-3.5 text-base font-extrabold border-2 transition ${value === k
              ? 'bg-navy-800 text-white border-navy-800 shadow-md'
              : 'bg-white text-navy-800 border-navy-800/20'}`}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
