import { useSyncExternalStore } from 'react';
import type { Ball, LiveMatchState, Score } from '../lib/live-feed';

function ballText(ball: Ball) {
  const total = ball.batRuns + ball.extras;
  if (ball.wicket) return 'Wicket';
  if (ball.extraType === 'wide') return 'Wide · 1 extra';
  if (ball.extraType === 'no-ball') return `No-ball · ${total} ${total === 1 ? 'run' : 'runs'}`;
  if (total === 0) return 'Dot ball';
  if (total === 4) return 'Four';
  if (total === 6) return 'Six';
  return `${total} ${total === 1 ? 'run' : 'runs'}`;
}

function chaseStatus(score: Score) {
  if (score.target === null) return score.completed ? `${score.battingTeam} finished on ${score.runs}.` : 'First innings in progress';
  if (score.runs >= score.target) return `${score.battingTeam} won by ${10 - score.wickets} wickets.`;
  if (score.completed) {
    if (score.runs === score.target - 1) return 'Match tied.';
    const margin = score.target - 1 - score.runs;
    return `${score.bowlingTeam} won by ${margin} ${margin === 1 ? 'run' : 'runs'}.`;
  }
  const needed = score.target - score.runs;
  const remaining = score.maxOvers * 6 - score.legalBalls;
  return `Need ${needed} ${needed === 1 ? 'run' : 'runs'} from ${remaining} ${remaining === 1 ? 'ball' : 'balls'}`;
}

function watchNetwork(changed: () => void) {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}
const formatTime = (time: number) => new Date(time).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// Screen readers hear wickets and results. Reading out every ball would drown the page.
function announcement(ball: Ball | undefined) {
  if (!ball) return '';
  const { score } = ball;
  if (score.completed) return `Innings over. ${score.battingTeam} ${score.runs} for ${score.wickets}. ${chaseStatus(score)}`;
  return ball.wicket ? `Wicket. ${ball.batter} is out. ${score.battingTeam} ${score.runs} for ${score.wickets}.` : '';
}

export function LiveMatch({ live }: { live: LiveMatchState }) {
  const { feed, connection, retryNow } = live;
  const online = useSyncExternalStore(watchNetwork, () => navigator.onLine);
  const score = feed?.score;

  return (
    <section className="live-match" aria-labelledby="match-heading">
      <div className="match-heading">
        <h1 id="match-heading">Demo match</h1>
        <span className="live-status" data-connection={connection} role="status">
          {connection === 'live' ? 'Live' : connection === 'loading' ? 'Connecting' : online ? 'Reconnecting' : 'Offline'}
        </span>
      </div>
      <p className="visually-hidden" role="status">{announcement(feed?.balls.at(-1))}</p>
      {!score && connection !== 'retrying' && <p className="score-message">Loading the live score…</p>}
      {connection === 'retrying' && (
        <p className="score-message">
          {feed ? `${online ? 'Reconnecting.' : 'You’re offline.'} Showing the last received score, saved ${formatTime(feed.savedAt)}. ` : 'Couldn’t load the score. Retrying automatically. '}
          <button type="button" className="switch" onClick={retryNow}>Retry now</button>
        </p>
      )}
      {score && (
        <>
          <div className="scorecard">
            <p className="match-context">Match {score.matchNumber} · Innings {score.inningsInMatch}</p>
            <p className="matchup">{score.battingTeam} <span>vs</span> {score.bowlingTeam}</p>
            <div className="score-line">
              <span className="team-code" aria-label={score.battingTeam}>{score.battingShortName}</span>
              <strong className="score-value" aria-label={`${score.runs} runs for ${score.wickets} wickets`}>{score.runs}<span>/{score.wickets}</span></strong>
            </div>
            <dl className="match-stats">
              <div><dt>Overs</dt><dd>{score.overs} <span>/ {score.maxOvers}</span></dd></div>
              <div><dt>Run rate</dt><dd>{score.runRate.toFixed(2)}</dd></div>
              {score.target !== null && <div><dt>Target</dt><dd>{score.target}</dd></div>}
            </dl>
            <p className="chase-status">{chaseStatus(score)}</p>
          </div>
          <div className="deliveries">
            <h2>Ball by ball</h2>
            {!feed.balls.length && <p className="score-message">Waiting for the first delivery.</p>}
            <ol className="delivery-list" reversed tabIndex={0} aria-label="Recent deliveries, newest first">
              {[...feed.balls].reverse().map((ball) => (
                <li key={ball.seq} data-seq={ball.seq}>
                  <span className="delivery-marker" data-wicket={ball.wicket} aria-hidden="true">
                    {ball.wicket ? 'W' : ball.extraType === 'wide' ? 'Wd' : ball.extraType === 'no-ball' ? 'Nb' : ball.batRuns}
                  </span>
                  <div className="delivery-detail">
                    <strong>{ballText(ball)}</strong>
                    <span>{ball.commentary ?? `${ball.bowler} to ${ball.batter}`}</span>
                  </div>
                  <div className="delivery-score">
                    <strong>{ball.score.battingShortName} {ball.score.runs}/{ball.score.wickets}</strong>
                    <span>{ball.score.overs} overs</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </section>
  );
}
