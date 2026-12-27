import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Ball, LiveMatchState, Score } from '../lib/live-feed';
import type { ScorecardData } from './scorecard';

const count = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'}`;
const runsFrom = (ball: Ball) => ball.batRuns + ball.extras;
const isLegal = (ball: Ball) => !ball.extraType;

export function legalBallsInOver(balls: Ball[], last: Ball) {
  return balls.filter((ball) => ball.innings === last.innings && ball.over === last.over && isLegal(ball)).length;
}

export function ballText(ball: Ball) {
  const total = runsFrom(ball);
  if (ball.wicket) return `${ball.batter} is out`;
  if (ball.extraType === 'wide') return 'Wide, 1 extra';
  if (ball.extraType === 'no-ball') return `No-ball, ${count(total, 'run')}`;
  if (total === 0) return 'Dot ball';
  if (total === 4) return 'Four';
  if (total === 6) return 'Six';
  return count(total, 'run');
}

export function BallMarker({ ball }: { ball: Ball }) {
  const kind = ball.wicket ? 'wicket' : ball.extraType ? 'extra' : ball.batRuns === 6 ? 'six' : ball.batRuns === 4 ? 'four' : ball.batRuns ? 'runs' : 'dot';
  const text = ball.wicket ? 'W' : ball.extraType === 'wide' ? 'Wd' : ball.extraType === 'no-ball' ? 'Nb' : ball.batRuns;
  return <span className="ball" data-kind={kind} aria-hidden="true">{text}</span>;
}

export const matchOver = (score: Score | undefined) => score !== undefined && score.target !== null && (score.completed || score.runs >= score.target);

export function breakText({ connection, nextMatchIn }: LiveMatchState) {
  if (connection !== 'live' || nextMatchIn === undefined) return 'The next match starts after a short break.';
  if (nextMatchIn === null) return 'The next match starts when the admin is ready.';
  if (nextMatchIn === 0) return 'The next match is about to start.';
  return `Next match starts in ${Math.floor(nextMatchIn / 60)}:${String(nextMatchIn % 60).padStart(2, '0')}`;
}

// `need` is set only while a chase is on, and `winner` only once a match is over.
function describe(score: Score) {
  const { battingTeam, bowlingTeam, runs, wickets, target } = score;
  if (target === null) {
    return score.completed
      ? { title: `${battingTeam} finished on ${runs}/${wickets}`, detail: `${bowlingTeam} need ${runs + 1} to win` }
      : { title: battingTeam, detail: `Batting first against ${bowlingTeam}` };
  }
  const detail = 'The next match starts after a short break.';
  if (runs >= target) return { title: `${battingTeam} won by ${count(10 - wickets, 'wicket')}`, detail, short: `${score.battingShortName} won`, winner: score.battingShortName };
  if (score.completed) {
    const margin = target - 1 - runs;
    return margin
      ? { title: `${bowlingTeam} won by ${count(margin, 'run')}`, detail, short: `${score.bowlingShortName} won`, winner: score.bowlingShortName }
      : { title: 'Match tied', detail, short: 'Match tied', winner: '' };
  }
  const needed = target - runs;
  const remaining = score.maxOvers * 6 - score.legalBalls;
  return {
    title: battingTeam,
    detail: `Chasing ${target} against ${bowlingTeam}`,
    need: `${count(needed, 'run')} from ${count(remaining, 'ball')}`,
    short: `${needed} from ${remaining}`,
  };
}

// Screen readers hear wickets and results. Reading out every ball would drown the page.
function announcement(ball: Ball | undefined) {
  if (!ball) return '';
  const { score } = ball;
  const { title, detail } = describe(score);
  if (matchOver(score)) return `Match over. ${title}. ${detail}`;
  if (score.completed) return `Innings over. ${title}. ${detail}`;
  return ball.wicket ? `Wicket. ${ball.batter} is out. ${score.battingTeam} ${score.runs} for ${score.wickets}.` : '';
}

function Plate({ label, value }: { label: string; value: string }) {
  // Changing the key replays the short drop, like a new plate being hung.
  const digits = label === 'Runs' ? [...value] : [value];
  return (
    <div className="plate">
      <span>{label}</span>
      <div>{digits.map((digit, index) => <b key={`${index}:${digit}`}>{digit}</b>)}</div>
    </div>
  );
}

function ThisOver({ balls, waiting }: { balls: Ball[]; waiting: boolean }) {
  const last = balls.at(-1);
  if (!last) return null;
  const over = balls.filter((ball) => ball.innings === last.innings && ball.over === last.over);
  const left = Math.max(0, 6 - over.filter(isLegal).length);
  return (
    <div className="this-over" data-waiting={waiting}>
      <p>{waiting ? 'Waiting for the next ball' : `Over ${last.over}, ${last.bowler} bowling`}</p>
      <div className="balls" role="img" aria-label={`This over: ${over.map(ballText).join(', ')}`}>
        {over.map((ball) => <BallMarker key={ball.seq} ball={ball} />)}
        {Array.from({ length: left }, (_, index) => <span key={index} className="ball" data-kind="empty" />)}
      </div>
    </div>
  );
}

// The winner's name hangs on gold plates, letter by letter, over one burst of confetti.
function Result({ score, winner, title, scorecard }: { score: Score; winner: string; title: string; scorecard?: ScorecardData }) {
  const firstWickets = scorecard?.innings[0].wickets;
  // The last ball can arrive before the scorecard that names the player.
  const player = scorecard?.playerOfTheMatch;
  const teams = [
    { name: score.bowlingTeam, short: score.bowlingShortName, total: `${score.target! - 1}${firstWickets === undefined ? '' : `/${firstWickets}`}` },
    { name: score.battingTeam, short: score.battingShortName, total: `${score.runs}/${score.wickets}` },
  ];
  return (
    <>
      <div className="plates result" data-tied={!winner} role="img" aria-label={title}>
        <div className="plate">
          <span>{winner ? 'Winner' : 'Result'}</span>
          <div>{[...(winner || 'TIE')].map((letter, index) => <b key={index} style={{ animationDelay: `${index * 0.18}s` }}>{letter}</b>)}</div>
        </div>
        {winner && <div className="confetti">{Array.from({ length: 28 }, (_, index) => <i key={index} style={{ '--x': `${(index - 13.5) * 0.9}rem`, '--y': `${-3 - index * 5 % 7}rem` } as CSSProperties} />)}</div>}
      </div>
      <div className="summary">
      <dl className="totals">
        {teams.map(({ name, short, total }) => <div key={short} data-winner={short === winner}><dt>{name}</dt><dd>{total}</dd></div>)}
      </dl>
      {player && <p className="best"><span>Player of the match</span> <strong>{player.name}</strong> <span>{player.figures}</span></p>}
      </div>
    </>
  );
}

const moments = { four: 'Four', six: 'Six', wicket: 'Out' };

// Set for a moment after a four, six or wicket arrives live, never for balls loaded or replayed on opening.
function useMoment({ feed, connection }: LiveMatchState) {
  const [moment, setMoment] = useState<{ ball: Ball; kind: keyof typeof moments }>();
  const previous = useRef<number>(undefined);
  const ball = feed?.balls.at(-1);
  useEffect(() => {
    const next = previous.current !== undefined && ball?.seq === previous.current + 1;
    previous.current = connection === 'live' ? ball?.seq : undefined;
    const kind = !ball ? undefined : ball.wicket ? 'wicket' : ball.batRuns === 6 ? 'six' : ball.batRuns === 4 ? 'four' : undefined;
    if (!next || !ball || !kind || matchOver(ball.score)) return setMoment(undefined);
    setMoment({ ball, kind });
    const timer = setTimeout(() => setMoment(undefined), 1700);
    return () => clearTimeout(timer);
  }, [ball?.seq, connection]);
  return moment;
}

export type BoardMode = 'full' | 'mini' | 'hidden';

export function Board({ live, mode, desktop, scorecard }: { live: LiveMatchState; mode: BoardMode; desktop: boolean; scorecard?: ScorecardData }) {
  const { feed, connection } = live;
  const score = feed?.score;
  const moment = useMoment(live);
  const status = score && describe(score);
  const title = status ? (status.need && desktop ? `${status.title} need ${status.need}` : status.title) : 'Demo match';
  return (
    <section className={mode === 'hidden' ? undefined : 'board'} data-mode={mode} aria-labelledby="match-heading">
      <p className="visually-hidden" role="status">{announcement(feed?.balls.at(-1))}</p>
      <div className={mode === 'full' ? 'board-title' : 'visually-hidden'}>
        <h1 id="match-heading">{title}</h1>
        <p>{score && matchOver(score) ? breakText(live) : status?.detail ?? (connection === 'retrying' ? 'The score will appear when the connection returns.' : 'Loading the live score…')}</p>
        {/* It covers only the team name, so the score stays readable. Screen readers hear wickets above. */}
        {moment && mode === 'full' && <div key={moment.ball.seq} className="moment" data-kind={moment.kind} aria-hidden="true"><b>{moments[moment.kind]}</b><span>{moment.ball.batter}</span></div>}
      </div>
      {!score && mode === 'full' && <div className="blank-plates" aria-hidden="true"><i /><i /><i /></div>}
      {score && mode === 'full' && status?.winner !== undefined && <Result key={score.matchNumber} score={score} winner={status.winner} title={status.title} scorecard={scorecard?.matchNumber === score.matchNumber ? scorecard : undefined} />}
      {score && mode === 'full' && status?.winner === undefined && (
        <>
          <div className="plates" data-digits={`${score.runs}${score.wickets}`.length} role="img" aria-label={`${count(score.runs, 'run')} for ${count(score.wickets, 'wicket')} after ${score.overs} overs`}>
            <Plate label="Runs" value={String(score.runs)} />
            <Plate label="Wickets" value={String(score.wickets)} />
            <Plate label="Overs" value={score.overs} />
          </div>
          {status?.need && !desktop && <p className="need">Need {status.need}</p>}
          <ThisOver balls={feed.balls} waiting={live.waiting} />
        </>
      )}
      {score && mode === 'mini' && (
        <p className="mini-score">
          <span><strong>{score.battingShortName} {score.runs}/{score.wickets}</strong> {score.overs} overs</span>
          <span>{status?.short ?? `Run rate ${score.runRate.toFixed(2)}`}</span>
        </p>
      )}
    </section>
  );
}

const formatTime = (time: number) => new Date(time).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function ConnectionNotice({ live, online }: { live: LiveMatchState; online: boolean }) {
  const { feed, connection, retryNow } = live;
  if (connection !== 'retrying') return null;
  return (
    <div className="notice">
      <p>{feed ? `${online ? 'Reconnecting.' : 'You’re offline.'} Showing the last received score, saved ${formatTime(feed.savedAt)}.` : 'Couldn’t load the score. Retrying automatically.'}</p>
      <button type="button" className="link" onClick={retryNow}>Retry now</button>
    </div>
  );
}

export function BallFeed({ live }: { live: LiveMatchState }) {
  const { feed } = live;
  if (!feed) return null;
  const overs: Ball[][] = [];
  for (const ball of feed.balls) {
    const current = overs.at(-1)?.[0];
    if (current && current.innings === ball.innings && current.over === ball.over) overs.at(-1)!.push(ball);
    else overs.push([ball]);
  }
  return (
    <section className="feed" aria-labelledby="feed-heading">
      <h2 id="feed-heading" className="visually-hidden">Ball by ball</h2>
      {!overs.length && <p className="muted">Waiting for the first delivery.</p>}
      {overs.map((balls, index) => {
        const [first] = balls;
        const runs = count(balls.reduce((sum, ball) => sum + runsFrom(ball), 0), 'run');
        const open = index === overs.length - 1 && balls.filter(isLegal).length < 6 && !feed.score.completed;
        return (
          <section key={`${first.innings}-${first.over}`} className="over">
            <header>
              <h3>{first.innings === feed.score.innings ? '' : `${first.score.battingTeam}, `}{first.innings === feed.score.innings ? 'Over' : 'over'} {first.over}</h3>
              {/* The oldest over may be cut short by the history limit, so its total would be wrong. */}
              <span>{index === 0 && overs.length > 1 ? `${first.bowler} bowling` : open ? `${runs} so far` : `${runs}, ${first.bowler} bowling`}</span>
            </header>
            <ol className="delivery-list" reversed>
              {[...balls].reverse().map((ball) => (
                <li key={ball.seq} data-seq={ball.seq}>
                  <BallMarker ball={ball} />
                  <div>
                    <strong>{ballText(ball)}</strong>
                    <span>{ball.commentary ?? `${ball.bowler} to ${ball.batter}`}</span>
                  </div>
                  <span className="after">{ball.score.runs}/{ball.score.wickets}</span>
                </li>
              ))}
            </ol>
          </section>
        );
      }).reverse()}
    </section>
  );
}

export function RunRate({ score }: { score: Score | undefined }) {
  if (!score) return null;
  const remaining = score.maxOvers * 6 - score.legalBalls;
  const chasing = score.target !== null && !score.completed && score.runs < score.target && remaining > 0;
  return (
    <section className="fact" aria-labelledby="rate-heading">
      <h2 id="rate-heading">Run rate</h2>
      <p className="figure">{score.runRate.toFixed(2)}</p>
      {chasing && <p className="muted">{score.battingTeam} need {((score.target! - score.runs) * 6 / remaining).toFixed(2)} an over from here.</p>}
    </section>
  );
}
