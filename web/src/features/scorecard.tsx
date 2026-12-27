import { useEffect, useRef, useState } from 'react';
import type { LiveMatchState } from '../lib/live-feed';
import { BallFeed } from './live-match';

type Innings = {
  innings: number; team: string; shortName: string; started: boolean; completed: boolean;
  runs: number; wickets: number; overs: string;
  extras: { total: number; wides: number; noBalls: number };
  runsByOver: { over: number; runs: number; wickets: number }[];
  batting: { name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number; outTo: string | null }[];
  yetToBat: string[];
  bowling: { name: string; overs: string; runs: number; wickets: number; economy: number }[];
  fallOfWickets: { name: string; runs: number; wickets: number; overs: string }[];
};
export type ScorecardData = { seq: number; matchNumber: number; innings: Innings[]; playerOfTheMatch: { name: string; team: string; figures: string } | null };
const cacheKey = 'krikbuzz:demo:scorecard:2';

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
        // During a deploy the previous version may still answer.
        if (!scorecard.innings[0].runsByOver) throw new Error('Scorecard out of date');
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

function RunChart({ card }: { card: ScorecardData }) {
  const overs = [1, 2, 3, 4, 5];
  const most = Math.max(6, ...card.innings.flatMap(({ runsByOver }) => runsByOver.map(({ runs }) => runs)));
  return (
    <figure className="chart">
      <figcaption>
        <h2>Runs in each over</h2>
        <ul className="legend">
          {card.innings.map(({ team, shortName }) => <li key={team}><i data-team={shortName} />{team}</li>)}
          <li><i data-wicket />Wicket</li>
        </ul>
      </figcaption>
      <ol className="columns-by-over">
        {overs.map((over) => (
          <li key={over}>
            <div className="pair">
              {card.innings.map(({ team, shortName, runsByOver }) => {
                const own = runsByOver.find((entry) => entry.over === over);
                return (
                  <div key={team} className="column">
                    {own && (
                      <>
                        <span className="visually-hidden">Over {over}, {team}: {own.runs} runs, {own.wickets} wickets.</span>
                        <span className="fallen" aria-hidden="true">{Array.from({ length: own.wickets }, (_, index) => <i key={index} data-wicket />)}</span>
                        <b aria-hidden="true">{own.runs}</b>
                        <div data-team={shortName} style={{ height: `${own.runs / most * 9}rem` }} />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            <span aria-hidden="true">Over {over}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

export type MatchView = 'balls' | 'scorecard' | 'chart';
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
        <button type="button" aria-pressed={view === 'chart'} onClick={() => onView('chart')}>Run chart</button>
      </div>
      {view === 'balls' ? <BallFeed live={live} /> : (
        <section className="scorecard" aria-labelledby="scorecard-heading">
          <h2 id="scorecard-heading" className="visually-hidden">{view === 'chart' ? 'Run chart' : 'Scorecard'}</h2>
          {card && view === 'chart' ? <RunChart card={card} /> : card && shown ? (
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
