import { useEffect, useRef, useState } from 'react';
import { createActivitySession, getDisplayBase } from '../liveData';

export const REFRESH_MS = 60_000;
export const GRACE_MS = 30_000;
const RETRY_MS = 5_000;

/* Keeps a fresh single-use QR on the display. A new code replaces the old one every REFRESH_MS, but the
   old one stays scannable for GRACE_MS so a scan that started just before the swap still works.
   After a scan the next code is requested immediately, so the QR never disappears. */
export default function useActivitySession(activity, platform, enabled, onScan) {
  const [qrUrl, setQrUrl] = useState('');
  const [error, setError] = useState('');
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) {
      setQrUrl('');
      return undefined;
    }
    let active = true;
    let current = null;
    const streams = new Set();
    const timers = new Set();

    const later = (fn, ms) => {
      const timer = setTimeout(() => { timers.delete(timer); fn(); }, ms);
      timers.add(timer);
      return timer;
    };
    const cancel = (timer) => { clearTimeout(timer); timers.delete(timer); };
    const retire = (entry) => { entry.stream.close(); streams.delete(entry.stream); };

    const open = async () => {
      let token;
      try {
        ({ token } = await createActivitySession(activity, platform));
      } catch (err) {
        if (!active) return;
        if (!current) setError(`Activity unavailable: ${err.message}`);
        later(open, RETRY_MS);
        return;
      }
      if (!active) return;
      const stream = new EventSource(`${getDisplayBase()}/api/activity-events/${token}`);
      streams.add(stream);
      const entry = { stream, opened: false, refreshed: false, refreshTimer: null };

      stream.onopen = () => {
        if (!active || entry.opened) return;
        entry.opened = true;
        const previous = current;
        current = entry;
        setError('');
        setQrUrl(`${window.location.origin}/activity/${token}`);
        if (previous) later(() => retire(previous), GRACE_MS);
        entry.refreshTimer = later(() => { entry.refreshed = true; open(); }, REFRESH_MS);
      };
      stream.onmessage = () => {
        if (!active) return;
        retire(entry);
        cancel(entry.refreshTimer);
        if (current === entry) { current = null; setQrUrl(''); }
        onScanRef.current();
        if (!entry.refreshed) open();
      };
      stream.onerror = () => {
        retire(entry);
        cancel(entry.refreshTimer);
        if (!active) return;
        if (current === entry) { current = null; setQrUrl(''); }
        if (!current) setError('Activity connection lost. Retrying…');
        if (!entry.refreshed) later(open, RETRY_MS);
      };
    };

    open();
    return () => {
      active = false;
      timers.forEach(clearTimeout);
      streams.forEach(stream => stream.close());
    };
  }, [activity, platform, enabled]);

  return { qrUrl, error };
}
