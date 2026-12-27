import { useEffect, useRef, useState } from 'react';
import { Icon } from '../lib/icons';
import type { Ball, LeaderboardEntry, LiveMatchState, Score } from '../lib/live-feed';
import { legalBallsInOver } from './live-match';

const buckets = [{ value: '0-5', label: '0–5' }, { value: '6-10', label: '6–10' }, { value: '11+', label: '11+' }];
const labelFor = (bucket: string) => buckets.find(({ value }) => value === bucket)?.label ?? bucket;

type Session = { token: string; user: { id: string; role: 'fan' | 'admin' } };
type Prediction = { innings: number; over: number; bucket: string; points: number | null; voided: boolean };
type Props = { live: LiveMatchState; session: Session | null; onSessionExpired: () => void };

function nextOver(score: Score, last: Ball | undefined) {
  if (!last) return { innings: score.innings, over: 1, team: score.battingTeam };
  if (score.completed || last.over >= score.maxOvers) return { innings: score.innings + 1, over: 1, team: score.bowlingTeam };
  return { innings: score.innings, over: last.over + 1, team: score.battingTeam };
}

function resultText({ points, voided }: Prediction) {
  if (voided) return 'Void: over not bowled';
  if (points === null) return 'Waiting for the over';
  return `${points} points`;
}

function lockText(balls: Ball[], target: { innings: number }) {
  const last = balls.at(-1);
  if (!last || last.innings !== target.innings) return 'Locks when the innings starts';
  const left = 6 - legalBallsInOver(balls, last);
  return left > 0 ? `Locks in ${left} ${left === 1 ? 'ball' : 'balls'}` : 'Locks on the next ball';
}

export type PredictionState = ReturnType<typeof usePredictions>;

export function usePredictions({ live, session, onSessionExpired }: Props) {
  const { feed, connection, settlement } = live;
  const token = session?.token;
  const [predictions, setPredictions] = useState<Prediction[]>();
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>();
  const [leaderboardFailed, setLeaderboardFailed] = useState(false);
  const [predictionsFailed, setPredictionsFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  // A guest's pick, kept while they sign up or log in.
  const held = useRef<{ innings: number; over: number; bucket: string }>(undefined);
  const [suggestion, setSuggestion] = useState<{ over: number; bucket: string }>();
  const [scored, setScored] = useState<Prediction>();
  const waiting = useRef(new Set<string>());
  const picked = useRef<HTMLHeadingElement>(null);
  const focusPick = useRef(false);
  const expired = useRef(onSessionExpired);
  expired.current = onSessionExpired;

  // Leaderboard messages are not replayed, so reload after every reconnect.
  const connected = connection === 'live';
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/matches/demo/leaderboard', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Leaderboard unavailable');
        setLeaderboard((await response.json()).leaderboard);
        setLeaderboardFailed(false);
      })
      .catch(() => { if (!controller.signal.aborted) setLeaderboardFailed(true); });
    return () => controller.abort();
  }, [connected, reload]);

  useEffect(() => {
    if (!settlement) return;
    setLeaderboard(settlement.leaderboard);
    setLeaderboardFailed(false);
  }, [settlement]);

  useEffect(() => {
    setError('');
    setPredictions(undefined);
    setScored(undefined);
    setSuggestion(undefined);
    waiting.current.clear();
  }, [token]);

  // Announce only picks that were waiting while this tab was open, not older results.
  useEffect(() => {
    if (!predictions) return;
    const key = ({ innings, over }: Prediction) => `${innings}:${over}`;
    const result = predictions.find((prediction) => prediction.points !== null && !prediction.voided && waiting.current.has(key(prediction)));
    waiting.current = new Set(predictions.filter(({ points, voided }) => points === null && !voided).map(key));
    if (result) setScored(result);
  }, [predictions]);
  useEffect(() => {
    if (!scored) return;
    const timer = setTimeout(() => setScored(undefined), 6000);
    return () => clearTimeout(timer);
  }, [scored]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    fetch('/api/matches/demo/predictions', { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) return expired.current();
        if (!response.ok) throw new Error('Predictions unavailable');
        setPredictions((await response.json()).predictions);
        setPredictionsFailed(false);
      })
      .catch(() => { if (!controller.signal.aborted) setPredictionsFailed(true); });
    return () => controller.abort();
  }, [token, connected, settlement, reload]);

  const target = feed && nextOver(feed.score, feed.balls.at(-1));
  const chosen = target && predictions?.find(({ innings, over }) => innings === target.innings && over === target.over);

  // The buttons disappear after a pick, so move keyboard focus to the result.
  useEffect(() => {
    if (!chosen || !focusPick.current) return;
    focusPick.current = false;
    picked.current?.focus();
  }, [chosen]);

  async function submit(bucket: string) {
    if (!token || !target || pending) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/matches/demo/predictions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ innings: target.innings, over: target.over, bucket }),
        signal: AbortSignal.timeout(8000),
      });
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      const result = await response.json();
      if (!response.ok) setError(result.error ?? 'Please try again.');
      // Reload in both cases so a duplicate shows the pick that was stored.
      setReload((count) => count + 1);
      focusPick.current = response.ok;
      if (response.ok) setSuggestion(undefined);
      if (response.ok) setPredictions((current) => [result.prediction, ...(current ?? [])]);
    } catch {
      setError('Could not confirm your prediction. Try again in a moment.');
      setReload((count) => count + 1);
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    const pick = held.current;
    if (!token || !pick || !target) return;
    held.current = undefined;
    if (session?.user.role === 'admin') return;
    if (pick.innings === target.innings && pick.over === target.over) void submit(pick.bucket);
    else setSuggestion(pick);
  }, [token, Boolean(target)]);

  return {
    suggestion: chosen ? undefined : suggestion,
    hold: (bucket: string) => { if (target) held.current = { innings: target.innings, over: target.over, bucket }; },
    target, chosen, scored, predictions, predictionsFailed, leaderboard, leaderboardFailed, pending, error, picked, connected, submit,
    signedIn: Boolean(session),
    userId: session?.user.id,
    lock: feed && target ? lockText(feed.balls, target) : '',
    retry: () => setReload((count) => count + 1),
  };
}

export function PredictCard({ state }: { state: PredictionState }) {
  const { target, chosen, predictions, predictionsFailed, pending, error, picked, connected, submit, signedIn, lock, retry, hold, suggestion } = state;
  if (!target) return <section className="predict"><h2>Predict the next over</h2><p className="muted">Waiting for the live match…</p></section>;
  return (
    <section className="predict" aria-labelledby="predict-heading">
      <header>
        {/* The buttons disappear after a pick, so this heading takes keyboard focus. */}
        <h2 id="predict-heading" ref={picked} tabIndex={-1}>{chosen ? `You picked ${labelFor(chosen.bucket)} runs` : `Runs in over ${target.over}?`}</h2>
        <span className="lock"><Icon name="lock" size={18} />{lock}</span>
      </header>
      {suggestion && <p className="tip" role="status">Over {suggestion.over} started while you signed in. Tap {labelFor(suggestion.bucket)} again to pick it for over {target.over}.</p>}
      {chosen ? (
        <ul className="buckets">
          {buckets.map(({ value, label }) => <li key={value} className="bucket" data-state={value === chosen.bucket ? 'picked' : 'missed'}><b>{label}</b><span> runs</span></li>)}
        </ul>
      ) : signedIn ? (
        <div className="buckets" role="group" aria-label={`Runs in over ${target.over}`} aria-describedby="bucket-help">
          {buckets.map(({ value, label }) => (
            <button key={value} type="button" className="bucket" data-state={suggestion?.bucket === value ? 'suggested' : undefined} aria-disabled={pending} disabled={!connected || (!predictions && !predictionsFailed)} onClick={() => submit(value)}><b>{label}</b><span> runs</span></button>
          ))}
        </div>
      ) : (
        <div className="buckets">
          {buckets.map(({ value, label }) => <a key={value} className="bucket" href="#signup" onClick={() => hold(value)}><b>{label}</b><span> runs<i className="visually-hidden">, create an account to pick</i></span></a>)}
        </div>
      )}
      <p className="muted" id="bucket-help">
        {chosen ? `${target.team}, over ${target.over}. We’ll score your pick when the over ends.`
          : !connected ? 'Predictions open again when you’re back online.'
          : signedIn ? `${target.team} batting, extras included. Your first pick is final.`
          : <>{target.team} batting, extras included. <a href="#signup">Create an account</a> or <a href="#login">log in</a> to pick.</>}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {signedIn && predictionsFailed && <p className="error" role="alert">Couldn’t load your predictions. <button type="button" className="link" onClick={retry}>Retry</button></p>}
    </section>
  );
}

export function PredictionResult({ state: { scored } }: { state: PredictionState }) {
  return (
    <div className="toast" role="status">
      {scored && (
        <p key={`${scored.innings}:${scored.over}`} data-points={scored.points}>
          <strong>{scored.points === 10 ? 'Spot on! +10 points' : scored.points ? `Close! +${scored.points} points` : 'Not this time'}</strong>
          <span>You picked {labelFor(scored.bucket)} runs for over {scored.over}.</span>
        </p>
      )}
    </div>
  );
}

export function RecentPicks({ state: { predictions, predictionsFailed, signedIn } }: { state: PredictionState }) {
  if (!signedIn || (!predictions && predictionsFailed)) return null;
  return (
    <section aria-labelledby="picks-heading">
      <h2 id="picks-heading">Your picks</h2>
      {!predictions && <p className="muted">Loading your picks…</p>}
      {predictions?.length === 0 && <p className="muted">You haven’t made a pick yet.</p>}
      {!!predictions?.length && (
        <ul className="picks">
          {predictions.slice(0, 5).map((prediction) => (
            <li key={`${prediction.innings}-${prediction.over}`}>
              <strong>Over {prediction.over}: {labelFor(prediction.bucket)} runs</strong>
              <strong>{resultText(prediction)}</strong>
              <span>Match {Math.ceil(prediction.innings / 2)}, innings {(prediction.innings - 1) % 2 + 1}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Leaderboard({ state: { leaderboard, leaderboardFailed, userId, retry } }: { state: PredictionState }) {
  return (
    <section aria-labelledby="leaderboard-heading">
      <h2 id="leaderboard-heading">Leaderboard</h2>
      <p className="muted">10 points for the right range, 3 for the one next to it.</p>
      {!leaderboard && !leaderboardFailed && <p className="muted">Loading the leaderboard…</p>}
      {leaderboardFailed && <p className="error" role="alert">Couldn’t load the leaderboard. <button type="button" className="link" onClick={retry}>Retry</button></p>}
      {leaderboard?.length === 0 && <p>No predictions yet. Be the first.</p>}
      {!!leaderboard?.length && (
        <table className="leaderboard">
          <thead><tr><th scope="col">Rank</th><th scope="col">Fan</th><th scope="col">Points</th></tr></thead>
          <tbody>
            {leaderboard.map((entry) => (
              <tr key={entry.userId} data-you={entry.userId === userId}>
                <td>{entry.rank}</td>
                <td>{entry.name}{entry.userId === userId && ' (you)'}</td>
                <td>{entry.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
