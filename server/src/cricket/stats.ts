import type { Ball } from './simulator.ts';

export const topics = ['current_score', 'run_rate', 'target', 'top_scorer', 'leading_wicket_taker', 'player_runs', 'player_wickets',
  'last_over', 'last_ball', 'last_wicket', 'boundaries', 'extras', 'unsupported'] as const;
export const scopes = ['match', 'current_innings', 'first_innings'] as const;
export type Query = { topic: typeof topics[number]; scope: typeof scopes[number]; player: string | null };

export const refusal = 'I can’t answer that from this match’s recorded balls. Try asking about the score, run rate, target, top scorer, wickets, extras or the last over.';
export const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`;
const total = (balls: Ball[]) => balls.reduce((sum, ball) => sum + ball.batRuns + ball.extras, 0);
export const list = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

export function leaders(balls: Ball[], key: 'batter' | 'bowler', value: (ball: Ball) => number) {
  const totals = new Map<string, number>();
  for (const ball of balls) totals.set(ball[key], (totals.get(ball[key]) ?? 0) + value(ball));
  const best = Math.max(0, ...totals.values());
  return { best, names: [...totals].filter(([, amount]) => amount === best).map(([name]) => name) };
}

// `matchBalls` holds every stored ball of the current match in order. All figures
// in an answer are computed here, so none can come from the model or the question.
export function answerQuery(matchBalls: Ball[], { topic, scope, player }: Query): string {
  if (topic === 'unsupported') return refusal;
  const last = matchBalls.at(-1);
  if (!last) return 'No balls have been bowled in this match yet.';
  const { score } = last;
  const innings = scope === 'first_innings' ? last.innings - (score.inningsInMatch - 1) : last.innings;
  const balls = scope === 'match' ? matchBalls : matchBalls.filter((ball) => ball.innings === innings);
  const where = scope === 'match' ? 'in this match' : scope === 'first_innings' ? 'in the first innings' : 'in the current innings';
  const inningsScore = balls.at(-1)?.score ?? score;

  switch (topic) {
    case 'current_score':
      return `${inningsScore.battingTeam} ${scope === 'first_innings' && score.inningsInMatch === 2 ? 'made' : 'are'} ${inningsScore.runs}/${inningsScore.wickets} in ${inningsScore.overs} overs.`;
    case 'run_rate':
      return `The ${inningsScore.battingTeam} run rate is ${inningsScore.runRate.toFixed(2)} after ${inningsScore.overs} overs.`;
    case 'target': {
      if (score.target === null) return `There’s no target yet. ${score.battingTeam} are batting first and are ${score.runs}/${score.wickets}.`;
      if (score.runs >= score.target) return `${score.battingTeam} reached their target of ${score.target}.`;
      if (score.completed) return `The target was ${score.target}. ${score.battingTeam} finished on ${score.runs}.`;
      return `${score.battingTeam} are chasing ${score.target}. They need ${count(score.target - score.runs, 'run')} from ${count(score.maxOvers * 6 - score.legalBalls, 'ball')}.`;
    }
    case 'top_scorer': {
      const { best, names } = leaders(balls, 'batter', (ball) => ball.batRuns);
      if (!best) return `No batter has scored a run ${where} yet.`;
      return names.length === 1 ? `${names[0]} is the top scorer ${where} with ${count(best, 'run')}.` : `${list(names)} are level as top scorers ${where} with ${count(best, 'run')} each.`;
    }
    case 'leading_wicket_taker': {
      const { best, names } = leaders(balls, 'bowler', (ball) => Number(ball.wicket));
      if (!best) return `No wickets have fallen ${where} yet.`;
      return names.length === 1 ? `${names[0]} is the leading wicket-taker ${where} with ${count(best, 'wicket')}.` : `${list(names)} are level as leading wicket-takers ${where} with ${count(best, 'wicket')} each.`;
    }
    case 'player_runs': {
      if (!player) return refusal;
      const faced = balls.filter((ball) => ball.batter === player);
      if (!faced.length) return `${player} hasn’t faced a ball ${where}.`;
      const runs = faced.reduce((sum, ball) => sum + ball.batRuns, 0);
      return `${player} has scored ${count(runs, 'run')} from ${count(faced.filter((ball) => ball.extraType !== 'wide').length, 'ball')} ${where}.`;
    }
    case 'player_wickets': {
      if (!player) return refusal;
      const bowled = balls.filter((ball) => ball.bowler === player);
      if (!bowled.length) return `${player} hasn’t bowled ${where}.`;
      return `${player} has taken ${count(bowled.filter((ball) => ball.wicket).length, 'wicket')} ${where}.`;
    }
    case 'last_over': {
      // Skip the over in progress. An innings that ended early closes its last over.
      const open = !score.completed && !(last.legal && score.legalBalls % 6 === 0);
      const finished = matchBalls.filter((ball) => !open || ball.innings !== last.innings || ball.over !== last.over);
      const end = finished.at(-1);
      if (!end) return 'The first over is still in progress.';
      const over = finished.filter((ball) => ball.innings === end.innings && ball.over === end.over);
      return `The last completed over, over ${end.over} of the ${end.score.battingTeam} innings, bowled by ${end.bowler}, went for ${count(total(over), 'run')} and ${count(over.filter((ball) => ball.wicket).length, 'wicket')}.`;
    }
    case 'last_ball': {
      const runs = last.batRuns + last.extras;
      const result = last.wicket ? 'a wicket' : last.extraType ? `a ${last.extraType} worth ${count(runs, 'run')}` : count(runs, 'run');
      return `The last ball, ${last.bowler} to ${last.batter}, was ${result}.`;
    }
    case 'last_wicket': {
      const wicket = balls.findLast((ball) => ball.wicket);
      return wicket ? `The last wicket ${where} was ${wicket.batter}, dismissed by ${wicket.bowler} in over ${wicket.over}. ${wicket.score.battingTeam} were ${wicket.score.runs}/${wicket.score.wickets}.` : `No wickets have fallen ${where} yet.`;
    }
    case 'boundaries': {
      const hits = (runs: number) => balls.filter((ball) => ball.batRuns === runs).length;
      return `Boundaries ${where}: ${count(hits(4), 'four')} and ${hits(6)} ${hits(6) === 1 ? 'six' : 'sixes'}.`;
    }
    case 'extras':
      return `Extras ${where}: ${balls.reduce((sum, ball) => sum + ball.extras, 0)}.`;
  }
}
