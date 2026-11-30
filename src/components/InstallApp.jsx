import React, { useEffect, useState } from 'react';

// Install helper.
//  * Android and desktop Chrome/Edge: the browser offers an install prompt, we show a button for it.
//  * iPhone / iPad Safari: there is no prompt, so the button opens a short how-to.
//  * Already installed (opened from the home screen): nothing is shown.

let deferred = null; // survives re-renders and navigation within the page
const listeners = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; listeners.forEach((l) => l()); });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((l) => l()); });
}

export const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);

export const isIos = () => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const iPadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1; // iPad pretending to be a Mac
  return /iphone|ipad|ipod/i.test(ua) || iPadOs;
};

function useInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => listeners.delete(l);
  }, []);
  const installed = isStandalone();
  const ios = isIos();
  return { installed, ios, canPrompt: !!deferred, prompt: async () => {
    if (!deferred) return false;
    deferred.prompt();
    const r = await deferred.userChoice.catch(() => null);
    deferred = null; listeners.forEach((x) => x());
    return r?.outcome === 'accepted';
  } };
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" className="inline h-4 w-4 align-[-3px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 15V3" /><path d="M8 7l4-4 4 4" /><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
    </svg>
  );
}

function HowTo({ onClose, ios }) {
  return (
    <div className="fixed inset-0 z-[10000] bg-navy-950/60 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="card p-5 w-full max-w-sm pop text-left" onClick={(e) => e.stopPropagation()}>
        <div className="h-serif text-lg">Install this app</div>
        {ios ? (
          <ol className="mt-3 space-y-2 text-sm list-decimal pl-5">
            <li>Open this page in <b>Safari</b> (not inside another app).</li>
            <li>Tap the <b>Share</b> button <ShareIcon /> at the bottom of the screen.</li>
            <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
            <li>Tap <b>Add</b>. The Reprography icon appears on your home screen.</li>
          </ol>
        ) : (
          <ol className="mt-3 space-y-2 text-sm list-decimal pl-5">
            <li>Open the browser menu (<b>{'\u22EE'}</b> on Chrome, <b>{'\u2026'}</b> on Edge).</li>
            <li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li>
            <li>Confirm. The Reprography icon appears with your other apps.</li>
          </ol>
        )}
        <button className="btn-navy w-full mt-4" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

// variant "pill" = small button for the dark header, "link" = text link for the PIN screen
export default function InstallApp({ variant = 'pill' }) {
  const { installed, ios, canPrompt, prompt } = useInstall();
  const [help, setHelp] = useState(false);
  if (installed) return null;

  const click = async () => { if (canPrompt) { await prompt(); } else { setHelp(true); } };
  const icon = (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12" /><path d="M7 11l5 5 5-5" /><path d="M5 20h14" />
    </svg>
  );

  return (
    <>
      {variant === 'pill' ? (
        <button type="button" onClick={click} title="Install this app" aria-label="Install this app"
          className="inline-flex items-center gap-2 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 border border-white/25 px-3 py-2 text-sm font-semibold text-white transition">
          {icon}<span className="hidden sm:inline">Install</span>
        </button>
      ) : (
        <button type="button" onClick={click} className="mx-auto mt-5 flex items-center gap-2 text-sm font-bold text-navy-800 hover:text-navy-900 underline-offset-4 hover:underline">
          {icon} Install this app
        </button>
      )}
      {help && <HowTo ios={ios} onClose={() => setHelp(false)} />}
    </>
  );
}
