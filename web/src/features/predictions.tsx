import { useEffect, useRef, useState } from 'react';
import type { Ball, LeaderboardEntry, LiveMatchState, Score } from '../lib/live-feed';

const buckets = [{ value: '0-5', label: '0–5' }, { value: '6-10', label: '6–10' }, { value: '11+', label: '11+' }];
const labelFor = (bucket: string) => buckets.find(({ value }) => value === bucket)?.label ?? bucket;

type Session = { token: string; user: { id: string } };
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

export function Predictions({ live, session, onSessionExpired }: Props) {
  const { feed, connection, settlement } = live;
  const token = session?.token;
  const [predictions, setPredictions] = useState<Prediction[]>();
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>();
  const [leaderboardFailed, setLeaderboardFailed] = useState(false);
  const [predictionsFailed, setPredictionsFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const picked = useRef<HTMLParagraphElement>(null);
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
  }, [token]);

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
      if (response.ok) setPredictions((current) => [result.prediction, ...(current ?? [])]);
    } catch {
      setError('Could not confirm your prediction. Try again in a moment.');
      setReload((count) => count + 1);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="panel-grid">
      <section className="panel" aria-labelledby="predictions-heading">
        <h2 id="predictions-heading">Predict the next over</h2>
        {!target && <p className="score-message">Waiting for the live match…</p>}
        {target && <p className="prediction-over">Over {target.over} · {target.team} batting</p>}
        {target && !session && <p className="score-message"><a href="#account">Log in or sign up</a> to make a prediction.</p>}
        {target && session && (chosen
          ? <p role="status" ref={picked} tabIndex={-1}>You picked <strong>{labelFor(chosen.bucket)} runs</strong>.</p>
          : (
            <>
              <p className="score-message" id="bucket-help">How many runs, including extras? Your first pick is final and locks on the first ball.</p>
              <div className="buckets" role="group" aria-label={`Runs in over ${target.over}`} aria-describedby="bucket-help">
                {buckets.map(({ value, label }) => (
                  <button key={value} type="button" aria-disabled={pending} disabled={!connected || (!predictions && !predictionsFailed)} onClick={() => submit(value)}>{label}</button>
                ))}
              </div>
            </>
          ))}
        {error && <p className="error" role="alert">{error}</p>}
        {session && predictionsFailed && (
          <p className="error" role="alert">Couldn’t load your predictions. <button type="button" className="switch" onClick={() => setReload((count) => count + 1)}>Retry</button></p>
        )}
        {session && !predictions && !predictionsFailed && <p className="score-message">Loading your picks…</p>}
        {session && predictions?.length === 0 && <p className="score-message">You haven’t made a pick yet.</p>}
        {session && !!predictions?.length && (
          <>
            <h3>Your recent picks</h3>
            <ul className="picks">
              {predictions.slice(0, 5).map((prediction) => (
                <li key={`${prediction.innings}-${prediction.over}`}>
                  <span>Match {Math.ceil(prediction.innings / 2)}, innings {(prediction.innings - 1) % 2 + 1}, over {prediction.over}: {labelFor(prediction.bucket)}</span>
                  <strong>{resultText(prediction)}</strong>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section className="panel" aria-labelledby="leaderboard-heading">
        <h2 id="leaderboard-heading">Leaderboard</h2>
        <p className="score-message">10 points for the right range, 3 for the one next to it.</p>
        {!leaderboard && !leaderboardFailed && <p className="score-message">Loading the leaderboard…</p>}
        {leaderboardFailed && (
          <p className="error" role="alert">Couldn’t load the leaderboard. <button type="button" className="switch" onClick={() => setReload((count) => count + 1)}>Retry</button></p>
        )}
        {leaderboard?.length === 0 && <p>No predictions yet. Be the first.</p>}
        {!!leaderboard?.length && (
          <table className="leaderboard">
            <thead><tr><th scope="col">Rank</th><th scope="col">Fan</th><th scope="col">Points</th></tr></thead>
            <tbody>
              {leaderboard.map((entry) => (
                <tr key={entry.userId} data-you={entry.userId === session?.user.id}>
                  <td>{entry.rank}</td>
                  <td>{entry.name}{entry.userId === session?.user.id && ' (you)'}</td>
                  <td>{entry.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
