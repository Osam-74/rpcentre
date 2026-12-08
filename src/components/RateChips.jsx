import React from 'react';
import { naira } from '../lib/format.js';

// Read-only rates for the staff screens. Rates can only be changed in the Admin area.
export default function RateChips({ type, rates }) {
  const items = [
    ...(type !== 'photocopy' ? [[type === 'both' ? 'Print 1 page' : '1 page', rates.print_single_price], [type === 'both' ? 'Print 2 pages' : '2 pages', rates.print_bundle_price]] : []),
    ...(type !== 'print' ? [[type === 'both' ? 'Copy 1' : '1 copy', rates.copy_single_price], [type === 'both' ? 'Copy 3' : '3 copies', rates.copy_bundle_price]] : []),
  ];
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Current rates">
      {items.map(([label, value]) => (
        <span key={label} className="rounded-xl bg-navy-50 border border-navy-800/10 px-3 py-1.5 leading-tight">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-mute">{label}</span>
          <b className="text-navy-900">{naira(value)}</b>
        </span>
      ))}
    </div>
  );
}
