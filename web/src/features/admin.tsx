import { useEffect, useState } from 'react';
import type { Ball, LiveMatchState, MatchControl } from '../lib/live-feed';
import { BallMarker, ballText, breakText, matchOver } from './live-match';

const outcomes = [
  { value: '0', kind: 'dot', text: '0', label: 'Dot ball', action: 'Bowl a dot ball' },
  { value: '1', kind: 'runs', text: '1', label: '1 run', action: 'Bowl 1 run' },
  { value: '2', kind: 'runs', text: '2', label: '2 runs', action: 'Bowl 2 runs' },
  { value: '3', kind: 'runs', text: '3', label: '3 runs', action: 'Bowl 3 runs' },
  { value: '4', kind: 'four', text: '4', label: 'Four', action: 'Bowl a four' },
  { value: '6', kind: 'six', text: '6', label: 'Six', action: 'Bowl a six' },
  { value: 'wide', kind: 'extra', text: 'Wd', label: 'Wide', action: 'Bowl a wide' },
  { value: 'wicket', kind: 'wicket', text: 'W', label: 'Wicket', action: 'Bowl a wicket' },
];
const intervals = [2, 3, 5, 10, 20, 30];

function overLength(seconds: number) {
  const total = seconds * 6;
  return total < 60 ? `${total} seconds` : total === 60 ? '1 minute' : `${total / 60} minutes`;
}

type Props = { live: LiveMatchState; token: string; onSessionExpired: () => void };

export function AdminPanel({ live, token, onSessionExpired }: Props) {
  const { connection, control: announced } = live;
  const [control, setControl] = useState<MatchControl>();
  const [choice, setChoice] = useState<string>();
  const [bowled, setBowled] = useState<{ ball: Ball; saved: boolean }>();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const connected = connection === 'live';

  async function request<T>(path: string, method: string, body?: object): Promise<T | undefined> {
    const response = await fetch(`/api/matches/demo/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 401) return void onSessionExpired();
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  }

  // Changes made elsewhere arrive live but are not replayed, so reload after every reconnect.
  useEffect(() => {
    let current = true;
    request<{ control: MatchControl }>('control', 'GET').then((result) => {
      if (!current || !result) return;
      setControl(result.control);
      setFailed(false);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [token, connected, reload]);
  useEffect(() => { if (announced) setControl(announced); }, [announced]);

  async function act(work: () => Promise<void>, message: string) {
    if (pending) return;
    setPending(true);
    setError('');
    try { await work(); } catch { setError(message); } finally { setPending(false); }
  }
  const change = (next: Partial<MatchControl>) => act(async () => {
    const result = await request<{ control: MatchControl }>('control', 'PATCH', next);
    if (!result) return;
    setControl(result.control);
    setChoice(undefined);
    setBowled(undefined);
  }, 'Could not save that. Try again in a moment.');
  const bowl = () => act(async () => {
    setBowled(undefined);
    const result = await request<{ ball: Ball }>('simulate', 'POST', choice ? { outcome: choice } : {});
    if (!result) return;
    setBowled({ ball: result.ball, saved: choice === 'wicket' && !result.ball.wicket });
    setChoice(undefined);
  }, 'Could not confirm that ball. Check the score before you bowl again.');

  // The first ball of the next match starts it.
  const start = () => act(async () => {
    setBowled(undefined);
    setChoice(undefined);
    await request('simulate', 'POST', {});
  }, 'Could not start the match. Try again in a moment.');

  if (!control) {
    return (
      <section className="control" aria-labelledby="mode-heading">
        <h2 id="mode-heading">Who bowls?</h2>
        {failed
          ? <p className="error" role="alert">Couldn’t load the match controls. <button type="button" className="link" onClick={() => setReload((count) => count + 1)}>Retry</button></p>
          : <p className="muted">Loading the match controls…</p>}
      </section>
    );
  }

  const manual = control.mode === 'manual';
  const over = matchOver(live.feed?.score);
  return (
    <>
      {over && (
        <section className="control" aria-labelledby="start-heading">
          <h2 id="start-heading">Match finished</h2>
          <p className="muted">{breakText(live)}</p>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="button" className="button" aria-disabled={pending} onClick={start}>Start match now</button>
        </section>
      )}
      <section className="control" aria-labelledby="mode-heading">
        <h2 id="mode-heading">Who bowls?</h2>
        <div className="segments" role="group" aria-labelledby="mode-heading">
          <button type="button" aria-pressed={!manual} onClick={() => { if (manual) void change({ mode: 'automatic' }); }}>Automatic</button>
          <button type="button" aria-pressed={manual} onClick={() => { if (!manual) void change({ mode: 'manual' }); }}>Manual</button>
        </div>
        <p className="muted" role="status">{manual ? 'The match waits for you, then restarts after 10 idle minutes.' : 'The match bowls by itself. Switch to Manual to bowl each ball yourself.'}</p>
      </section>

      {!manual && (
        <section className="control" aria-labelledby="time-heading">
          <h2 id="time-heading">Time between balls</h2>
          <div className="times" role="group" aria-labelledby="time-heading">
            {intervals.map((seconds) => (
              <button key={seconds} type="button" aria-pressed={seconds === control.intervalSeconds} onClick={() => { if (seconds !== control.intervalSeconds) void change({ intervalSeconds: seconds }); }}><b>{seconds}</b> sec</button>
            ))}
          </div>
          <p className="muted" role="status">An over takes about {overLength(control.intervalSeconds)}.</p>
        </section>
      )}

      {manual && !over && (
        <section className="control" aria-labelledby="bowl-heading">
          <div>
            <h2 id="bowl-heading">Bowl the next ball</h2>
            <p className="muted">Pick a result, or leave it to chance.</p>
          </div>
          <div className="outcomes" role="group" aria-label="Result of the next ball">
            {outcomes.map(({ value, kind, text, label }) => (
              <button key={value} type="button" aria-pressed={value === choice} onClick={() => setChoice(value === choice ? undefined : value)}>
                <span className="ball" data-kind={kind} aria-hidden="true">{text}</span><span className="outcome-label">{label}</span>
              </button>
            ))}
          </div>
          {/* Keeps its height, so the button below never moves under a finger. */}
          <div className="last-ball">
          {error && <p className="error" role="alert">{error}</p>}
          <div role="status" hidden={Boolean(error)}>
            {bowled ? (
              <div className="bowled">
                <BallMarker ball={bowled.ball} />
                <div>
                  <strong>{bowled.saved ? 'Free hit, so not out' : ballText(bowled.ball)}</strong>
                  <span>{bowled.ball.bowler} to {bowled.ball.batter}</span>
                </div>
                <span className="after">{bowled.ball.score.runs}/{bowled.ball.score.wickets}</span>
              </div>
            ) : <p className="muted">Every fan sees it at once, and it can’t be undone.</p>}
          </div>
          </div>
          <button type="button" className="button" aria-disabled={pending} onClick={bowl}>{outcomes.find(({ value }) => value === choice)?.action ?? 'Bowl a random ball'}</button>
        </section>
      )}
      {!manual && !over && error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
