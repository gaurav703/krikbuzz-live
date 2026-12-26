import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Ask } from './features/ask';
import { Chat } from './features/chat';
import { LiveMatch } from './features/live-match';
import { Predictions } from './features/predictions';
import { Recap } from './features/recap';
import { WicketAlerts } from './features/wicket-alerts';
import { useLiveMatch } from './lib/live-feed';

type Session = { token: string; user: { id: string; name: string; role: 'fan' | 'admin' } };
const storageKey = 'krikbuzz-session';

function readSession(): Session | null {
  const value = sessionStorage.getItem(storageKey);
  try { return value ? JSON.parse(value) : null; } catch { return null; }
}

export function App() {
  const live = useLiveMatch();
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [session, setSession] = useState(readSession);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  // Signing in or out replaces the form, so keep keyboard focus in this section.
  const accountHeading = useRef<HTMLHeadingElement>(null);
  const focusAccount = useRef(false);
  useEffect(() => {
    if (focusAccount.current) accountHeading.current?.focus();
    focusAccount.current = false;
  }, [session]);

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
      focusAccount.current = true;
      setSession(signedIn);
    } catch {
      setError('Could not reach the server. Try again in a moment.');
    } finally {
      setPending(false);
    }
  }

  function expireSession() {
    sessionStorage.removeItem(storageKey);
    setSession(null);
    setMode('login');
    setError('Your session expired. Log in again.');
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
      focusAccount.current = true;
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
        <a href="#account">{session ? 'Account' : 'Log in'}</a>
      </header>
      <LiveMatch live={live} />
      <div className="panel-grid">
        <Recap live={live} />
        <WicketAlerts />
      </div>
      <Predictions live={live} session={session} onSessionExpired={expireSession} />
      <div className="panel-grid">
        <Chat live={live} session={session} onSessionExpired={expireSession} />
        <Ask />
      </div>
      <section className="panel" id="account" aria-labelledby="auth-heading">
        <h2 id="auth-heading" ref={accountHeading} tabIndex={-1}>{session ? `Welcome, ${session.user.name}` : mode === 'signup' ? 'Create a fan account' : 'Log in'}</h2>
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
