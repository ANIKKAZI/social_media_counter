import { useEffect, useRef, useState } from 'react';
import { createActivitySession, getDisplayBase } from '../liveData';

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
    let stream;
    let timer;
    const start = async () => {
      try {
        const { token } = await createActivitySession(activity, platform);
        if (!active) return;
        stream = new EventSource(`${getDisplayBase()}/api/activity-events/${token}`);
        stream.onopen = () => {
          if (!active) return;
          setError('');
          setQrUrl(`${window.location.origin}/activity/${token}`);
          timer = setTimeout(() => {
            stream.close();
            setQrUrl('');
            start();
          }, 75_000);
        };
        stream.onmessage = () => {
          if (!active) return;
          stream.close();
          clearTimeout(timer);
          setQrUrl('');
          onScanRef.current();
        };
        stream.onerror = () => {
          stream.close();
          clearTimeout(timer);
          if (!active) return;
          setQrUrl('');
          setError('Activity connection lost. Retrying…');
          timer = setTimeout(start, 5000);
        };
      } catch (err) {
        if (!active) return;
        setQrUrl('');
        setError(`Activity unavailable: ${err.message}`);
        timer = setTimeout(start, 5000);
      }
    };
    start();
    return () => {
      active = false;
      clearTimeout(timer);
      stream?.close();
    };
  }, [activity, platform, enabled]);

  return { qrUrl, error };
}
