import type { Ball } from './simulator.ts';
import { count, leaders, list } from './stats.ts';

export type Fact = { id: string; text: string };

// Every possible highlight, written here from stored balls. The model may only
// choose between them. The first three are used when it can't.
export function inningsFacts(balls: Ball[]): Fact[] {
  const { score } = balls.at(-1)!;
  const facts: Fact[] = [];
  const chased = score.target !== null && score.runs >= score.target;
  if (score.target === null) facts.push({ id: 'total', text: `${score.battingTeam} finished on ${score.runs}/${score.wickets} from ${score.overs} overs.` });
  else if (chased) facts.push({ id: 'total', text: `${score.battingTeam} chased down ${score.target} with ${count(10 - score.wickets, 'wicket')} in hand.` });
  else if (score.runs === score.target - 1) facts.push({ id: 'total', text: `The match was tied, with both teams on ${score.runs}.` });
  else facts.push({ id: 'total', text: `${score.battingTeam} finished on ${score.runs}/${score.wickets}, losing by ${count(score.target - 1 - score.runs, 'run')}.` });

  const batters = leaders(balls, 'batter', (ball) => ball.batRuns);
  if (batters.best) facts.push({ id: 'top_scorer', text: `${list(batters.names)} top-scored with ${count(batters.best, 'run')}${batters.names.length > 1 ? ' each' : ''}.` });

  const overs = new Map<number, number>();
  for (const ball of balls) overs.set(ball.over, (overs.get(ball.over) ?? 0) + ball.batRuns + ball.extras);
  const [biggestOver, overRuns] = [...overs].reduce((best, over) => over[1] > best[1] ? over : best);
  facts.push({ id: 'biggest_over', text: `Over ${biggestOver} was the most expensive, going for ${count(overRuns, 'run')}.` });

  const bowlers = leaders(balls, 'bowler', (ball) => Number(ball.wicket));
  facts.push(bowlers.best
    ? { id: 'top_bowler', text: `${list(bowlers.names)} led the bowling with ${count(bowlers.best, 'wicket')}${bowlers.names.length > 1 ? ' each' : ''}.` }
    : { id: 'top_bowler', text: `${score.bowlingTeam} didn’t take a wicket.` });

  const hits = (runs: number) => balls.filter((ball) => ball.batRuns === runs).length;
  facts.push({ id: 'boundaries', text: `${score.battingTeam} hit ${count(hits(4), 'four')} and ${hits(6)} ${hits(6) === 1 ? 'six' : 'sixes'}.` });
  const extras = balls.reduce((sum, ball) => sum + ball.extras, 0);
  if (extras) facts.push({ id: 'extras', text: `${score.bowlingTeam} gave away ${count(extras, 'extra')}.` });
  return facts;
}
