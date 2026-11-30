import React from 'react';
import { fmtDateLong } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import InstallApp from './InstallApp.jsx';

export default function Header({ right }) {
  const { lock, staffName, role } = useSession();
  return (
    <header className="text-white" style={{ background: 'linear-gradient(135deg,#0A1240 0%,#0D1B6E 55%,#1A2FA8 100%)' }}>
      <div className="mx-auto max-w-5xl px-4 py-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-serif font-bold text-base sm:text-xl leading-tight truncate">Federal College of Education, Iwo</div>
          <div className="text-gold-500 font-bold text-sm sm:text-base tracking-wide">Reprography Center</div>
          <div className="text-white/70 text-xs mt-0.5 truncate">
            {fmtDateLong()}
            {role === 'staff' && staffName && <span className="text-white"> {'\u00B7'} <span className="font-bold">{staffName}</span></span>}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {right}
          <InstallApp />
          <button onClick={lock} title="Lock the app" aria-label="Lock the app"
            className="group inline-flex items-center gap-2 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 border border-white/25 backdrop-blur px-3.5 py-2 text-sm font-semibold text-white transition">
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] transition group-hover:text-gold-500" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
              <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
              <circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
            </svg>
            <span className="hidden sm:inline">Lock</span>
          </button>
        </div>
      </div>
    </header>
  );
}
