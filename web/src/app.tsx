import { useEffect, useState, type FormEvent } from 'react';

type Session = { token: string; user: { name: string; role: 'fan' | 'admin' } };
const storageKey = 'krikbuzz-session';

function readSession(): Session | null {
  const value = sessionStorage.getItem(storageKey);
  try { return value ? JSON.parse(value) : null; } catch { return null; }
}

export function App() {
  const [health, setHealth] = useState('Checking connection');
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [session, setSession] = useState(readSession);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal })
      .then((response) => setHealth(response.ok ? 'Server connected' : 'Server unavailable'))
      .catch(() => { if (!controller.signal.aborted) setHealth('Server unavailable'); });
    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(form)),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? 'Please try again.');
        return;
      }
      const signedIn = { token: result.token, user: result.user };
      sessionStorage.setItem(storageKey, JSON.stringify(signedIn));
      setSession(signedIn);
    } catch {
      setError('Could not reach the server. Try again in a moment.');
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    if (!session) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (!response.ok) throw new Error('Sign out failed');
      sessionStorage.removeItem(storageKey);
      setSession(null);
    } catch {
      setError('Could not sign out. Try again in a moment.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main>
      <header>
        <a className="brand" href="/">Krikbuzz <span>Live</span></a>
        <p role="status">{health}</p>
      </header>
      <section className="intro" aria-labelledby="intro-heading">
        <h1 id="intro-heading">Demo match</h1>
        <p>The match simulator is coming in Phase 2. Fan accounts are ready to try.</p>
      </section>
      <section className="panel" aria-labelledby="auth-heading">
        <h2 id="auth-heading">{session ? `Welcome, ${session.user.name}` : mode === 'signup' ? 'Create a fan account' : 'Log in'}</h2>
        {session ? (
          <>
            {error && <p className="error" role="alert">{error}</p>}
            <button type="button" disabled={pending} onClick={signOut}>{pending ? 'Please wait…' : 'Sign out'}</button>
          </>
        ) : (
          <>
            <form key={mode} onSubmit={submit}>
              {mode === 'signup' && <label>Name<input name="name" autoComplete="name" maxLength={80} required /></label>}
              <label>Email<input name="email" type="email" autoComplete="email" required /></label>
              <label>Password<input name="password" type="password" minLength={12} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required /></label>
              {error && <p className="error" role="alert">{error}</p>}
              <button type="submit" disabled={pending}>{pending ? 'Please wait…' : mode === 'signup' ? 'Sign up' : 'Log in'}</button>
            </form>
            <button type="button" className="switch" disabled={pending} onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setError(''); }}>
              {mode === 'signup' ? 'Already have an account? Log in' : 'Create an account'}
            </button>
          </>
        )}
      </section>
    </main>
  );
}
