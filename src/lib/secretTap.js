import { useCallback, useRef } from 'react';

// Same rule as the flo app: 5 taps within 3 seconds triggers the action.
export function secretTapDetector(onTriggered, needed = 5, windowMs = 3000) {
  let taps = [];
  return (now = Date.now()) => {
    taps = [...taps, now].filter((t) => now - t < windowMs);
    if (taps.length >= needed) { taps = []; onTriggered(); return true; }
    return false;
  };
}

export function useSecretTap(onTriggered) {
  const ref = useRef(null);
  if (!ref.current) ref.current = secretTapDetector(() => onTriggered());
  return useCallback(() => ref.current(), []);
}
