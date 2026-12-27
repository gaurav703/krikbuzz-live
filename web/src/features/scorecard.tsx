import { useEffect, useRef, useState } from 'react';
import type { LiveMatchState } from '../lib/live-feed';
import { BallFeed } from './live-match';

type Innings = {
  innings: number; team: string; shortName: string; started: boolean; completed: boolean;
  runs: number; wickets: number; overs: string;
  extras: { total: number; wides: number; noBalls: number };
  batting: { name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number; outTo: string | null }[];
  yetToBat: string[];
  bowling: { name: string; overs: string; runs: number; wickets: number; economy: number }[];
  fallOfWickets: { name: string; runs: number; wickets: number; overs: string }[];
};
export type ScorecardData = { seq: number; matchNumber: number; innings: Innings[] };
const cacheKey = 'krikbuzz:demo:scorecard';

function saved(): ScorecardData | undefined {
  try {
    const card = JSON.parse(localStorage.getItem(cacheKey) ?? 'null');
    if (card?.innings?.length === 2) return card;
  } catch {
    // Storage may be unavailable in a private browser session.
  }
}

// Reloads after every ball while `wanted`, so fans who aren't looking at it cost nothing.
export function useScorecard(live: LiveMatchState, wanted: boolean) {
  const [card, setCard] = useState(saved);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const newest = useRef(0);
  const seq = live.feed?.balls.at(-1)?.seq;
  const connected = live.connection === 'live';
  useEffect(() => {
    if (!wanted) return;
    // On a slow network the next ball can arrive first, so let every request finish and keep the newest.
    fetch('/api/matches/demo/scorecard', { signal: AbortSignal.timeout(8000) })
      .then(async (response) => {
        if (!response.ok) throw new Error('Scorecard unavailable');
        const { scorecard } = await response.json() as { scorecard: ScorecardData };
        setFailed(false);
        if (scorecard.seq < newest.current) return;
        newest.current = scorecard.seq;
        setCard(scorecard);
        try { localStorage.setItem(cacheKey, JSON.stringify(scorecard)); } catch { /* It stays available until this tab closes. */ }
      })
      .catch(() => setFailed(true));
  }, [wanted, seq, connected, reload]);
  return { card, failed, retry: () => setReload((count) => count + 1) };
}

const Column = ({ short, name }: { short: string; name: string }) => <th scope="col"><abbr title={name}>{short}</abbr></th>;

function InningsCard({ innings }: { innings: Innings }) {
  const { team, batting, bowling, extras, fallOfWickets, yetToBat } = innings;
  if (!innings.started) return <p className="muted">{team} haven’t batted yet.</p>;
  return (
    <>
      <table className="card">
        <caption className="visually-hidden">{team} batting</caption>
        <thead><tr><th scope="col">Batter</th><Column short="R" name="Runs" /><Column short="B" name="Balls faced" /><Column short="4s" name="Fours" /><Column short="6s" name="Sixes" /><Column short="SR" name="Strike rate" /></tr></thead>
        <tbody>
          {batting.map((batter) => (
            <tr key={batter.name}>
              <th scope="row">{batter.name}<span>{batter.outTo ? `Out to ${batter.outTo}` : 'Not out'}</span></th>
              <td><b>{batter.runs}</b></td><td>{batter.balls}</td><td>{batter.fours}</td><td>{batter.sixes}</td><td>{batter.strikeRate.toFixed(0)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><th scope="row">Extras</th><td colSpan={5}><b>{extras.total}</b> ({extras.wides} wd, {extras.noBalls} nb)</td></tr>
          <tr><th scope="row">Total</th><td colSpan={5}><b>{innings.runs}/{innings.wickets}</b> ({innings.overs} overs)</td></tr>
        </tfoot>
      </table>
      {yetToBat.length > 0 && <p className="card-note"><b>{innings.completed ? 'Did not bat' : 'Yet to bat'}</b> {yetToBat.join(', ')}</p>}
      {fallOfWickets.length > 0 && <p className="card-note"><b>Fall of wickets</b> {fallOfWickets.map((wicket) => `${wicket.runs}/${wicket.wickets} ${wicket.name} (${wicket.overs})`).join(', ')}</p>}
      <table className="card">
        <caption className="visually-hidden">Bowling against {team}</caption>
        <thead><tr><th scope="col">Bowler</th><Column short="O" name="Overs" /><Column short="R" name="Runs" /><Column short="W" name="Wickets" /><Column short="Econ" name="Runs per over" /></tr></thead>
        <tbody>
          {bowling.map((bowler) => (
            <tr key={bowler.name}><th scope="row">{bowler.name}</th><td>{bowler.overs}</td><td>{bowler.runs}</td><td><b>{bowler.wickets}</b></td><td>{bowler.economy.toFixed(2)}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export type MatchView = 'balls' | 'scorecard';
type Props = { live: LiveMatchState; state: ReturnType<typeof useScorecard>; view: MatchView; onView: (view: MatchView) => void };

export function MatchDetails({ live, state, view, onView }: Props) {
  const { card, failed, retry } = state;
  // Follows the team at the crease until a fan picks one, and again in the next match.
  const [picked, setPicked] = useState<number>();
  const shown = card?.innings.find(({ innings }) => innings === picked) ?? card?.innings.findLast(({ started }) => started) ?? card?.innings[0];
  return (
    <div className="details">
      <div className="segments" role="group" aria-label="Match view">
        <button type="button" aria-pressed={view === 'balls'} onClick={() => onView('balls')}>Ball by ball</button>
        <button type="button" aria-pressed={view === 'scorecard'} onClick={() => onView('scorecard')}>Scorecard</button>
      </div>
      {view === 'balls' ? <BallFeed live={live} /> : (
        <section className="scorecard" aria-labelledby="scorecard-heading">
          <h2 id="scorecard-heading" className="visually-hidden">Scorecard</h2>
          {card && shown ? (
            <>
              <div className="teams" role="group" aria-label="Team">
                {card.innings.map((innings) => (
                  <button key={innings.innings} type="button" aria-pressed={innings === shown} onClick={() => setPicked(innings.innings)}>
                    <span>{innings.team}</span> <b>{innings.started ? `${innings.runs}/${innings.wickets}` : '–'}</b>
                  </button>
                ))}
              </div>
              <InningsCard innings={shown} />
            </>
          ) : failed
            ? <p className="error" role="alert">Couldn’t load the scorecard. <button type="button" className="link" onClick={retry}>Retry</button></p>
            : <p className="muted">Loading the scorecard…</p>}
        </section>
      )}
    </div>
  );
}
