import React from 'react';
import { fmtDateLong } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';

export default function Header({ right }) {
  const { lock } = useSession();
  return (
    <header className="text-white" style={{ background: 'linear-gradient(135deg,#0A1240 0%,#0D1B6E 55%,#1A2FA8 100%)' }}>
      <div className="mx-auto max-w-5xl px-4 py-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-serif font-bold text-base sm:text-xl leading-tight truncate">Federal College of Education, Iwo</div>
          <div className="text-gold-500 font-bold text-sm sm:text-base tracking-wide">Reprography Center</div>
          <div className="text-white/70 text-xs mt-0.5">{fmtDateLong()}</div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {right}
          <button onClick={lock} className="btn-gold btn-sm !py-2.5" title="Lock the app">
            <span aria-hidden>{'\uD83D\uDD12'}</span> Lock
          </button>
        </div>
      </div>
    </header>
  );
}
