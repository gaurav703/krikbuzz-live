import { ballsPerOver, teamFor } from './rules.ts';
import type { Ball } from './simulator.ts';
import { count } from './stats.ts';

const oversText = (legalBalls: number) => `${Math.floor(legalBalls / ballsPerOver)}.${legalBalls % ballsPerOver}`;
const sum = (balls: Ball[], value: (ball: Ball) => number) => balls.reduce((total, ball) => total + value(ball), 0);
const rate = (amount: number, balls: number, per: number) => balls ? Number((amount * per / balls).toFixed(2)) : 0;

function inningsCard(number: number, balls: Ball[]) {
  const team = teamFor(number);
  const score = balls.at(-1)?.score;
  const wickets = balls.filter((ball) => ball.wicket);
  // Two batters open and each wicket brings in the next, unless it ended the innings.
  const batted = score ? Math.min(team.players.length, 2 + wickets.length - Number(score.completed && balls.at(-1)!.wicket)) : 0;
  const batting = team.players.slice(0, batted).map((name) => {
    const own = balls.filter((ball) => ball.batter === name);
    const runs = sum(own, (ball) => ball.batRuns);
    const faced = own.filter((ball) => ball.extraType !== 'wide').length;
    return {
      name, runs, balls: faced,
      fours: own.filter((ball) => ball.batRuns === 4).length,
      sixes: own.filter((ball) => ball.batRuns === 6).length,
      strikeRate: rate(runs, faced, 100),
      outTo: own.find((ball) => ball.wicket)?.bowler ?? null,
    };
  });
  const bowling = [...new Set(balls.map((ball) => ball.bowler))].map((name) => {
    const own = balls.filter((ball) => ball.bowler === name);
    const legalBalls = own.filter((ball) => ball.legal).length;
    // Wides and no-balls count against the bowler.
    const runs = sum(own, (ball) => ball.batRuns + ball.extras);
    return { name, overs: oversText(legalBalls), runs, wickets: own.filter((ball) => ball.wicket).length, economy: rate(runs, legalBalls, ballsPerOver) };
  });
  return {
    innings: number, team: team.name, shortName: team.shortName,
    started: Boolean(score), completed: score?.completed ?? false,
    runs: score?.runs ?? 0, wickets: score?.wickets ?? 0, overs: score?.overs ?? '0.0',
    extras: {
      total: sum(balls, (ball) => ball.extras),
      wides: sum(balls, (ball) => ball.extraType === 'wide' ? ball.extras : 0),
      noBalls: sum(balls, (ball) => ball.extraType === 'no-ball' ? ball.extras : 0),
    },
    runsByOver: [...new Set(balls.map((ball) => ball.over))].map((over) => {
      const own = balls.filter((ball) => ball.over === over);
      return { over, runs: sum(own, (ball) => ball.batRuns + ball.extras), wickets: own.filter((ball) => ball.wicket).length };
    }),
    batting, yetToBat: team.players.slice(batted), bowling,
    fallOfWickets: wickets.map((ball) => ({ name: ball.batter, runs: ball.score.runs, wickets: ball.score.wickets, overs: ball.score.overs })),
  };
}

type InningsCard = ReturnType<typeof inningsCard>;

// One point per run and 20 per wicket. A tie goes to the winning team, then to the batting order.
function playerOfTheMatch([first, second]: InningsCard[]) {
  if (!second.completed) return null;
  const players = [[first, second], [second, first]].flatMap(([own, other]) => [...own.batting, ...own.yetToBat.map((name) => ({ name, runs: 0, balls: 0 }))].map(({ name, runs, balls }) => {
    const bowled = other.bowling.find((bowler) => bowler.name === name);
    const parts = [];
    if (runs) parts.push(`${count(runs, 'run')} from ${count(balls, 'ball')}`);
    if (bowled?.wickets) parts.push(`${count(bowled.wickets, 'wicket')} for ${count(bowled.runs, 'run')}`);
    return { name, team: own.shortName, figures: parts.join(', '), points: runs + 20 * (bowled?.wickets ?? 0), won: own.runs > other.runs };
  }));
  const best = players.reduce((top, player) => player.points > top.points || (player.points === top.points && player.won && !top.won) ? player : top);
  return best.points ? { name: best.name, team: best.team, figures: best.figures } : null;
}

// `matchBalls` holds every stored ball of the current match in order.
export function buildScorecard(matchBalls: Ball[]) {
  const first = matchBalls[0]?.innings ?? 1;
  const innings = [first, first + 1].map((number) => inningsCard(number, matchBalls.filter((ball) => ball.innings === number)));
  return {
    seq: matchBalls.at(-1)?.seq ?? 0,
    matchNumber: Math.ceil(first / 2),
    innings,
    playerOfTheMatch: playerOfTheMatch(innings),
  };
}
