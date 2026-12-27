import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { AdminPanel } from './features/admin';
import { Ask } from './features/ask';
import { Chat } from './features/chat';
import { Board, ConnectionNotice, matchOver, RunRate } from './features/live-match';
import { Leaderboard, PredictCard, PredictionResult, RecentPicks, usePredictions } from './features/predictions';
import { Recap } from './features/recap';
import { MatchDetails, useScorecard, type MatchView } from './features/scorecard';
import { WicketAlerts } from './features/wicket-alerts';
import { Icon } from './lib/icons';
import { useLiveMatch } from './lib/live-feed';
import { goTo, useDesktop, useRoute, type Route } from './lib/route';

type Session = { token: string; user: { id: string; name: string; role: 'fan' | 'admin' } };
const storageKey = 'krikbuzz-session';

// Fans stay signed in on this browser for up to seven days. An admin session ends with its tab.
function readSession(): Session | null {
  try { return JSON.parse(sessionStorage.getItem(storageKey) ?? localStorage.getItem(storageKey) ?? 'null'); } catch { return null; }
}
const saveSession = (session: Session) => (session.user.role === 'admin' ? sessionStorage : localStorage).setItem(storageKey, JSON.stringify(session));
function forgetSession({ token }: Session) {
  for (const storage of [sessionStorage, localStorage]) if (storage.getItem(storageKey)?.includes(token)) storage.removeItem(storageKey);
}

function PasswordField({ signup }: { signup: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label id="password-label" htmlFor="password">Password</label>
      <div className="password">
        <input id="password" name="password" type={shown ? 'text' : 'password'} minLength={12} autoComplete={signup ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false} aria-describedby={signup ? 'password-help' : undefined} required />
        <button type="button" className="link" aria-describedby="password-label" onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
      </div>
      {signup && <p className="muted" id="password-help">At least 12 characters</p>}
    </div>
  );
}

function watchNetwork(changed: () => void) {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}

const tabs = [{ route: 'match', label: 'Match' }, { route: 'predict', label: 'Predict' }, { route: 'admin', label: 'Admin' }, { route: 'chat', label: 'Chat' }, { route: 'ask', label: 'Ask' }] as const;
const titles: Partial<Record<Route, string>> = { login: 'Log in', signup: 'Create account', account: 'Account', alerts: 'Wicket alerts' };

export function App() {
  const live = useLiveMatch();
  const [session, setSession] = useState(readSession);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const online = useSyncExternalStore(watchNetwork, () => navigator.onLine);
  const desktop = useDesktop();
  const requested = useRoute();
  // Admins run the match instead of predicting it, so each role has one of the two tabs.
  const admin = session?.user.role === 'admin';
  const home = admin ? 'admin' : 'predict';
  const route = session && (requested === 'login' || requested === 'signup') ? 'account'
    : !session && (requested === 'account' || requested === 'admin') ? 'login'
    : requested === 'predict' || requested === 'admin' ? home : requested;
  const mode = route === 'login' ? 'login' : 'signup';
  // On a wide screen the match is always visible, so the side panel opens on the first tab.
  const panel = desktop && route === 'match' ? home : route;
  const title = titles[route];

  // Remember the last tab, so signing in returns a fan to what they were doing.
  const lastTab = useRef<Route>('match');
  const screen = useRef<HTMLElement>(null);
  const previous = useRef(route);
  const focusScreen = useRef(false);
  const expired = useRef(false);
  // Changing the visitor clears chat drafts and questions, so the next person never sees them.
  const [visitor, setVisitor] = useState(0);
  const lastUser = useRef(session?.user.id);
  useEffect(() => {
    if (!titles[route]) lastTab.current = route;
    if (previous.current === route) return;
    previous.current = route;
    if (!desktop) window.scrollTo(0, 0);
    if (titles[route] || focusScreen.current) screen.current?.focus({ preventScroll: true });
    focusScreen.current = false;
    setError(expired.current ? 'Your session expired. Log in again.' : '');
    expired.current = false;
  }, [route, desktop]);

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
      if (lastUser.current && lastUser.current !== signedIn.user.id) setVisitor((count) => count + 1);
      lastUser.current = signedIn.user.id;
      saveSession(signedIn);
      setSession(signedIn);
      focusScreen.current = true;
      const first = signedIn.user.role === 'admin' ? 'admin' : 'predict';
      goTo(lastTab.current === 'chat' || lastTab.current === 'ask' ? lastTab.current : first);
    } catch {
      setError('Could not reach the server. Try again in a moment.');
    } finally {
      setPending(false);
    }
  }

  // Signing in or out in one tab changes the others too.
  useEffect(() => {
    function changed(event: StorageEvent) {
      if (event.key !== storageKey && event.key !== null) return;
      const next = readSession();
      setSession(next);
      if (lastUser.current && lastUser.current !== next?.user.id) setVisitor((count) => count + 1);
      lastUser.current = next?.user.id ?? lastUser.current;
    }
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);

  function expireSession() {
    if (session) forgetSession(session);
    setSession(null);
    expired.current = true;
    goTo('login');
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
      forgetSession(session);
      focusScreen.current = true;
      setVisitor((count) => count + 1);
      setSession(null);
    } catch {
      setError('Could not sign out. Try again in a moment.');
    } finally {
      setPending(false);
    }
  }

  const predictions = usePredictions({ live, session, onSessionExpired: expireSession });
  const [view, setView] = useState<MatchView>('balls');
  const scorecard = useScorecard(live, matchOver(live.feed?.score) || (view !== 'balls' && (desktop || route === 'match')));
  const place = predictions.leaderboard?.find(({ userId }) => userId === session?.user.id);
  const status = live.connection === 'live' ? 'Live' : live.connection === 'loading' ? 'Connecting' : online ? 'Reconnecting' : 'Offline';

  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="#match">Krikbuzz Live</a>
        <span className="live-status" data-connection={live.connection} role="status">{status}</span>
        <a className="top-link" href="#alerts"><Icon name="bell" /><span>Wicket alerts</span></a>
        <a className="top-link" href={session ? '#account' : '#login'}>
          {session ? <b className="avatar" aria-hidden="true">{session.user.name.slice(0, 1).toUpperCase()}</b> : <Icon name="user" />}
          <span>{session ? 'Account' : 'Log in'}</span>
        </a>
      </header>
      <main>
        <Board live={live} scorecard={scorecard.card} desktop={desktop} mode={desktop || route === 'match' ? 'full' : title ? 'hidden' : 'mini'} />
        <ConnectionNotice live={live} online={online} />
        <div className="columns">
          <div className="match-body" hidden={!desktop && route !== 'match'} {...(desktop && { role: 'region', 'aria-label': 'Match details', tabIndex: 0 })}>
            {!desktop && !admin && route === 'match' && <PredictCard state={predictions} />}
            <MatchDetails live={live} state={scorecard} view={view} onView={setView} />
            <div className="facts"><Recap live={live} /><RunRate score={live.feed?.score} /></div>
          </div>
          <div className="side">
            {title
              ? <a className="back" href={`#${lastTab.current}`}><Icon name="back" />{desktop ? 'Back' : title}</a>
              : null}
            <nav className="tabs" aria-label="Sections" data-hidden={Boolean(title)}>
              {tabs.filter((tab) => tab.route !== (admin ? 'predict' : 'admin') && (!desktop || tab.route !== 'match')).map((tab) => (
                <a key={tab.route} href={`#${tab.route}`} aria-current={tab.route === panel ? 'page' : undefined}><Icon name={tab.route} />{tab.label}</a>
              ))}
            </nav>
            <section className="screen" data-screen={panel} ref={screen} tabIndex={-1} aria-label={title ?? tabs.find((tab) => tab.route === panel)?.label} hidden={panel === 'match'}>
              {panel === 'predict' && (
                <div className="stack">
                  <PredictCard state={predictions} />
                  <RecentPicks state={predictions} />
                  <Leaderboard state={predictions} />
                </div>
              )}
              {panel === 'admin' && session && (
                <div className="stack">
                  <AdminPanel live={live} token={session.token} onSessionExpired={expireSession} />
                  <Leaderboard state={predictions} />
                </div>
              )}
              {/* Chat, questions and alerts stay mounted, so drafts and subscriptions survive a tab change. */}
              <div hidden={panel !== 'chat'} className="fill"><Chat key={visitor} live={live} session={session} active={panel === 'chat'} onSessionExpired={expireSession} /></div>
              <div hidden={panel !== 'ask'} className="fill"><Ask key={visitor} /></div>
              {(panel === 'login' || panel === 'signup') && (
                <form key={mode} className="account-form" onSubmit={submit}>
                  <h2>{mode === 'signup' ? 'Create your account' : 'Log in'}</h2>
                  {mode === 'signup' && <p className="muted">Predict overs, climb the leaderboard and join the chat.</p>}
                  {mode === 'signup' && <div><label htmlFor="name">Name</label><input id="name" name="name" autoComplete="name" maxLength={80} aria-describedby="name-help" required /><p className="muted" id="name-help">Shown on the leaderboard and in chat</p></div>}
                  <div><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" required /></div>
                  <PasswordField signup={mode === 'signup'} />
                  {error && <p className="error" role="alert">{error}</p>}
                  <button type="submit" className="button" disabled={pending}>{pending ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Log in'}</button>
                  <p className="switch-form">{mode === 'signup' ? 'Already have an account?' : 'New here?'} <a href={mode === 'signup' ? '#login' : '#signup'}>{mode === 'signup' ? 'Log in' : 'Create account'}</a></p>
                </form>
              )}
              <div className="stack" hidden={panel !== 'account' && panel !== 'alerts'}>
                {session && panel === 'account' && (
                  <div className="profile">
                    <b className="avatar" aria-hidden="true">{session.user.name.slice(0, 1).toUpperCase()}</b>
                    <div><h2>{session.user.name}{admin && <span className="role">Admin</span>}</h2><p className="muted">{admin ? 'You run the match, so you can’t make predictions.' : place ? `Rank ${place.rank}, ${place.points} points` : 'Not in the top 20 yet'}</p></div>
                  </div>
                )}
                <WicketAlerts />
                {session && panel === 'account' && (
                  <>
                    {admin ? <a className="button" href="#admin">Run the match</a> : <RecentPicks state={predictions} />}
                    {error && <p className="error" role="alert">{error}</p>}
                    <button type="button" className="button secondary" disabled={pending} onClick={signOut}>{pending ? 'Please wait…' : 'Sign out'}</button>
                  </>
                )}
              </div>
            </section>
          </div>
        </div>
      </main>
      <PredictionResult state={predictions} />
    </div>
  );
}
