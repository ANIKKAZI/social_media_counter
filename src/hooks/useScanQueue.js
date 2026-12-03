import { useCallback, useEffect, useRef, useState } from 'react';

// Gives the customer time to reach the social page and look back at the display before the activity runs.
export const SCAN_DELAY_MS = 10_000;
const MAX_QUEUED = 3;

/* Runs scan-triggered activities one at a time. The first scan starts after SCAN_DELAY_MS; scans that
   arrive while an activity is running wait their turn and start as soon as it calls finish(). */
export default function useScanQueue(run, onBusyChange) {
  const [waiting, setWaiting] = useState(false);
  const state = useRef({ busy: false, queued: 0, timer: null });
  const runRef = useRef(run);
  const busyRef = useRef(onBusyChange);
  runRef.current = run;
  busyRef.current = onBusyChange;

  const begin = useCallback((delayMs) => {
    const s = state.current;
    s.busy = true;
    busyRef.current?.(true);
    if (delayMs <= 0) { setWaiting(false); runRef.current(); return; }
    setWaiting(true);
    s.timer = setTimeout(() => { s.timer = null; setWaiting(false); runRef.current(); }, delayMs);
  }, []);

  const enqueue = useCallback(() => {
    const s = state.current;
    if (!s.busy) begin(SCAN_DELAY_MS);
    else if (s.queued < MAX_QUEUED) s.queued += 1;
  }, [begin]);

  const finish = useCallback(() => {
    const s = state.current;
    if (s.queued > 0) { s.queued -= 1; begin(0); return; }
    s.busy = false;
    busyRef.current?.(false);
  }, [begin]);

  useEffect(() => {
    const s = state.current;
    return () => {
      clearTimeout(s.timer);
      if (s.busy) { s.busy = false; busyRef.current?.(false); }
    };
  }, []);

  return { enqueue, finish, waiting };
}
