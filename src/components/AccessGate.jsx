import { useCallback, useEffect, useState } from 'react';
import { fetchDisplaySession, getDisplayBase, submitPin } from '../liveData';

const shell = { position: 'fixed', inset: 0, zIndex: 10000, background: 'linear-gradient(160deg, #08080f, #10101c 60%, #0b0b14)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center', color: '#fff', fontFamily: "'Helvetica Neue', Arial, sans-serif" };
const muted = { fontSize: 14, color: 'rgba(255,255,255,0.55)', lineHeight: 1.6, maxWidth: 360 };

function Message({ title, children }) {
  return <div style={shell}><div style={{ fontSize: 28, fontWeight: 700, marginBottom: 14 }}>{title}</div><div style={muted}>{children}</div></div>;
}

function PinPrompt({ name, onUnlocked }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = useCallback(async (value) => {
    setBusy(true);
    setError('');
    try {
      await submitPin(value);
      onUnlocked();
    } catch (err) {
      setPin('');
      if (err.status === 429) setError(`Too many attempts. Try again in ${Math.max(1, Math.ceil((err.retryAfterSec || 60) / 60))} min.`);
      else if (err.status === 401) setError('Incorrect PIN.');
      else setError('Could not reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  }, [onUnlocked]);

  const onChange = (event) => {
    const value = event.target.value.replace(/\D/g, '').slice(0, 4);
    setPin(value);
    if (value.length === 4) submit(value);
  };

  return <div style={shell}>
    <div style={{ fontSize: 28, fontWeight: 700, marginBottom: 8 }}>{name}</div>
    <div style={{ ...muted, marginBottom: 28 }}>Enter your 4-digit PIN to open this display.</div>
    <input aria-label="PIN" type="password" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" autoFocus maxLength={4} value={pin} onChange={onChange} disabled={busy}
      style={{ width: 200, padding: '14px 0', fontSize: 34, letterSpacing: 18, textAlign: 'center', paddingLeft: 18, borderRadius: 14, border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.06)', color: '#fff', outline: 'none' }} />
    <div role="alert" style={{ height: 24, marginTop: 18, fontSize: 14, color: '#ff6b8a' }}>{error}</div>
  </div>;
}

// Shows the display only after the link is valid and the PIN has been entered (once per device).
export default function AccessGate({ children }) {
  const [state, setState] = useState(() => (getDisplayBase() ? { status: 'checking' } : { status: 'nokey' }));

  const check = useCallback(async () => {
    try {
      const session = await fetchDisplaySession();
      setState(session.authenticated ? { status: 'ready' } : { status: 'pin', name: session.name });
    } catch (err) {
      setState(err.status === 404 ? { status: 'inactive' } : { status: 'offline' });
    }
  }, []);

  useEffect(() => {
    if (state.status === 'checking') check();
    if (state.status !== 'offline') return undefined;
    const retry = setTimeout(check, 5000);
    return () => clearTimeout(retry);
  }, [state.status, check]);

  switch (state.status) {
    case 'ready': return children;
    case 'pin': return <PinPrompt name={state.name} onUnlocked={() => setState({ status: 'ready' })} />;
    case 'inactive': return <Message title="Display not active">This link is no longer active. Please contact Viral Counters for a new link.</Message>;
    case 'nokey': return <Message title="Viral Counters">Open the display link you were given to start.</Message>;
    case 'offline': return <Message title="Can't reach the server">Check the internet connection. Retrying…</Message>;
    default: return <Message title="Viral Counters">Loading…</Message>;
  }
}
