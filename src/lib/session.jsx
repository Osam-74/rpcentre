import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const IDLE_MS = 10 * 60 * 1000; // auto-lock after 10 minutes of inactivity

const Ctx = createContext(null);
export const useSession = () => useContext(Ctx);

// One provider per role. The token lives in memory only (not localStorage), so a
// page refresh or closing the tab always puts the PIN pad back.
export function SessionProvider({ role, children }) {
  const [token, setToken] = useState(null);
  const [mustChange, setMustChange] = useState(false);
  const [staffName, setStaffName] = useState(null);
  const tokenRef = useRef(null);
  tokenRef.current = token;

  const lock = useCallback(async () => {
    const t = tokenRef.current;
    setToken(null);
    setMustChange(false);
    setStaffName(null);
    if (t) { try { await api.logout(t); } catch { /* ignore */ } }
  }, []);

  const unlock = useCallback((t, change, name) => { setToken(t); setMustChange(!!change); setStaffName(name || null); }, []);

  // Inactivity timer
  useEffect(() => {
    if (!token) return undefined;
    let timer = setTimeout(lock, IDLE_MS);
    const reset = () => { clearTimeout(timer); timer = setTimeout(lock, IDLE_MS); };
    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll', 'mousemove'];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => { clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, reset)); };
  }, [token, lock]);

  return (
    <Ctx.Provider value={{ role, token, mustChange, setMustChange, staffName, unlock, lock }}>
      {children}
    </Ctx.Provider>
  );
}
