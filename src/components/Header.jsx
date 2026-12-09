import React from 'react';
import { fmtDateLong } from '../lib/format.js';
import { useSession } from '../lib/session.jsx';
import InstallApp from './InstallApp.jsx';

export default function Header({ right }) {
  const { lock, staffName, role } = useSession();
  const isAdmin = role === 'admin';
  return (
    <header className="text-white bg-navy-800 rounded-b-[28px]">
      <div className={`mx-auto max-w-5xl px-4 pt-4 ${isAdmin ? 'pb-10' : 'pb-12'}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-3">
            <div className="h-11 w-11 shrink-0 rounded-2xl bg-gold-500 text-navy-950 font-black grid place-items-center" aria-hidden="true">RC</div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm text-white/75 truncate">{isAdmin ? 'Reprography Center' : 'Federal College of Education, Iwo'}</div>
              <div className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight">{isAdmin ? 'Admin area' : 'Reprography Center'}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {right}
            <InstallApp />
            <button onClick={lock} title="Lock the app" aria-label="Lock the app"
              className="group inline-flex items-center justify-center gap-2 h-11 min-w-[44px] rounded-2xl bg-white/10 hover:bg-white/20 active:scale-95 border border-white/25 px-3 text-sm font-semibold text-white transition">
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] transition group-hover:text-gold-500" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
                <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
                <circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
              </svg>
              <span className="hidden sm:inline">Lock</span>
            </button>
          </div>
        </div>
        {!isAdmin && (
          <>
            <div className="mt-5 text-xs text-white/70">{fmtDateLong()}</div>
            <h1 className="text-2xl font-extrabold tracking-tight">{staffName ? `Welcome, ${staffName}` : 'Welcome'}</h1>
          </>
        )}
      </div>
    </header>
  );
}
