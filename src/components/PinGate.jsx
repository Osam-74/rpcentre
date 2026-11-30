import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.js';
import { useSession } from '../lib/session.jsx';
import { secretTapDetector } from '../lib/secretTap.js';
import InstallApp from './InstallApp.jsx';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];

function Dots({ n, error }) {
  return (
    <div className={`flex gap-5 justify-center my-8 ${error ? 'shake' : ''}`}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`h-4 w-4 rounded-full transition ${error ? 'bg-red-500 ring-4 ring-red-500/20' : i < n ? 'bg-navy-700 ring-4 ring-navy-700/20' : 'bg-[#D4D8E8]'}`} />
      ))}
    </div>
  );
}

function Pad({ onPress, disabled }) {
  return (
    <div className="grid grid-cols-3 gap-3 w-full max-w-[320px] mx-auto select-none">
      {KEYS.map((k, i) =>
        k === '' ? <span key={i} /> : (
          <button
            key={i}
            type="button"
            disabled={disabled}
            onClick={() => onPress(k)}
            className="h-[72px] rounded-2xl bg-white border border-navy-800/10 shadow-sm text-2xl font-extrabold text-navy-900 active:bg-navy-100 active:scale-95 transition disabled:opacity-40"
            aria-label={k === 'del' ? 'Delete' : k}
          >
            {k === 'del' ? '\u232B' : k}
          </button>
        )
      )}
    </div>
  );
}

// Reusable 4 digit entry: calls onComplete(pin) when 4 digits are entered.
export function usePinEntry(onComplete) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const doneRef = useRef(onComplete);
  doneRef.current = onComplete;

  const press = useCallback((k) => {
    setPin((p) => {
      if (k === 'del') return p.slice(0, -1);
      if (p.length >= 4) return p;
      const next = p + k;
      if (next.length === 4) setTimeout(() => doneRef.current(next), 120);
      return next;
    });
  }, []);

  useEffect(() => {
    const h = (e) => {
      if (e.key >= '0' && e.key <= '9') press(e.key);
      else if (e.key === 'Backspace') press('del');
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [press]);

  const clear = useCallback(() => setPin(''), []);
  const fail = useCallback(() => {
    setError(true);
    setTimeout(() => { setError(false); setPin(''); }, 700);
  }, []);
  return { pin, error, press, clear, fail };
}

function ChangePin({ title, subtitle, onDone }) {
  const { token, setMustChange } = useSession();
  const [first, setFirst] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const { pin, error, press, clear, fail } = usePinEntry(async (value) => {
    setMsg('');
    if (first === null) {
      if (value === '0000') { setMsg('0000 is the default. Choose a different PIN.'); fail(); return; }
      setFirst(value); clear(); return;
    }
    if (value !== first) { setMsg('The two PINs did not match. Start again.'); setFirst(null); fail(); return; }
    setBusy(true);
    try {
      await api.changeOwnPin(token, value);
      setMustChange(false);
      onDone?.();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'Could not save the PIN.');
      setFirst(null); fail();
    } finally { setBusy(false); }
  });

  return (
    <>
      <h1 className="h-serif text-2xl text-center">{title}</h1>
      <p className="text-center text-mute text-sm mt-1">{first === null ? subtitle : 'Enter the new PIN again to confirm'}</p>
      <Dots n={pin.length} error={error} />
      <p className="text-center text-red-600 text-sm font-semibold min-h-[20px] mb-3">{msg}</p>
      <Pad onPress={press} disabled={busy} />
    </>
  );
}

// Full-screen "Welcome, Name" shown for a moment after a correct staff PIN. Tap to skip.
function Welcome({ name, onDone }) {
  useEffect(() => { const t = setTimeout(onDone, 1600); return () => clearTimeout(t); }, [onDone]);
  return (
    <button type="button" onClick={onDone} className="fixed inset-0 z-[9999] flex flex-col items-center justify-center text-white text-center px-6 welcome-in" style={{ background: 'linear-gradient(135deg,#0A1240 0%,#0D1B6E 55%,#1A2FA8 100%)' }} aria-label="Continue">
      <div className="h-16 w-16 rounded-full bg-white/10 border border-white/25 flex items-center justify-center mb-5" aria-hidden>
        <svg viewBox="0 0 24 24" className="h-8 w-8 text-gold-500" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </div>
      <div className="text-xs font-bold tracking-[0.2em] uppercase text-white/70">Welcome</div>
      <div className="font-serif font-black text-3xl sm:text-4xl mt-1 break-words max-w-full">{name}</div>
      <div className="text-gold-500 font-bold mt-3 text-sm">Reprography Center</div>
    </button>
  );
}

// On the staff PIN pad, tapping the printer icon 5 times (within 3 seconds) opens the admin PIN pad.
const goAdmin = secretTapDetector(() => { window.location.assign('/admin'); });

function Brand({ section }) {
  return (
    <div className="text-center mb-6">
      <div onClick={section ? undefined : () => goAdmin()} className="mx-auto mb-4 h-[72px] w-[72px] rounded-[22px] flex items-center justify-center text-3xl shadow-[0_8px_30px_rgba(61,107,223,0.4)] select-none" style={{ background: 'linear-gradient(145deg,#0D1B6E 0%,#2A4FCF 50%,#6B8FFF 100%)', WebkitTapHighlightColor: 'transparent' }}>
        <span aria-hidden>{'\uD83D\uDDA8\uFE0F'}</span>
      </div>
      <div className="text-[11px] font-bold tracking-[0.14em] uppercase text-mute">Federal College of Education, Iwo</div>
      <div className="h-serif text-xl mt-1">Reprography Center{section ? <span className="text-gold-600"> {section}</span> : null}</div>
    </div>
  );
}

// Wrap content that needs a PIN. role = 'staff' | 'admin'
export default function PinGate({ children, section }) {
  const { role, token, mustChange, unlock, staffName } = useSession();
  const [welcomed, setWelcomed] = useState(false);
  const [msg, setMsg] = useState('');
  const [locked, setLocked] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (locked <= 0) return undefined;
    const t = setInterval(() => setLocked((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [locked]);

  const { pin, error, press, clear, fail } = usePinEntry(async (value) => {
    if (locked > 0) return;
    setBusy(true); setMsg('');
    try {
      const r = await api.login(role, value);
      if (r.ok) { unlock(r.token, r.must_change, r.staff_name); clear(); return; }
      if (r.locked_seconds) { setLocked(r.locked_seconds); setMsg(''); }
      else setMsg(`Incorrect PIN. ${r.attempts_left} ${r.attempts_left === 1 ? 'try' : 'tries'} left.`);
      fail();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'Could not reach the server. Check the internet connection.');
      fail();
    } finally { setBusy(false); }
  });

  // reset the welcome each time the app is locked again
  useEffect(() => { if (!token) setWelcomed(false); }, [token]);
  const done = useCallback(() => setWelcomed(true), []);

  if (token && !mustChange) {
    if (role === 'staff' && staffName && !welcomed) return <Welcome name={staffName} onDone={done} />;
    return children;
  }

  return (
    <div className="fixed inset-0 z-[9999] overflow-y-auto flex items-center justify-center p-6" style={{ background: 'linear-gradient(180deg,#F2F4F9 0%,#E8ECF5 100%)' }}>
      <div className="w-full max-w-sm py-6">
        <Brand section={section} />
        {token && mustChange ? (
          <ChangePin
            title={role === 'admin' ? 'Set a new admin PIN' : `Hello${staffName ? `, ${staffName}` : ''}`}
            subtitle={role === 'admin' ? 'First time here. Choose a 4-digit PIN (not 0000).' : 'First time here. Choose your own 4-digit PIN (not 0000).'}
          />
        ) : (
          <>
            <p className="text-center text-[11px] font-bold tracking-[0.14em] uppercase text-mute">
              {role === 'admin' ? 'Enter admin PIN' : 'Enter PIN to continue'}
            </p>
            <Dots n={pin.length} error={error} />
            <p className="text-center text-sm font-semibold min-h-[20px] mb-3 text-red-600">
              {locked > 0 ? `Too many wrong tries. Try again in ${Math.floor(locked / 60)}:${String(locked % 60).padStart(2, '0')}.` : msg}
            </p>
            <Pad onPress={press} disabled={busy || locked > 0} />
            <InstallApp variant="link" />
          </>
        )}
      </div>
    </div>
  );
}
