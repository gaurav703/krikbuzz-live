export const demoMatchId = 'demo';
export const oversPerInnings = 5;
export const ballsPerOver = 6;

const teams = [
  {
    name: 'Mumbai Meteors', shortName: 'MUM',
    players: ['Arjun Rao', 'Dev Shah', 'Rohan Patil', 'Neel Desai', 'Vir Malhotra', 'Kabir Sethi', 'Jay Menon', 'Ishan Mehta', 'Om Kulkarni', 'Karan Bhat', 'Avi Joshi'],
  },
  {
    name: 'Chennai Strikers', shortName: 'CHE',
    players: ['Hari Raman', 'Vikram Iyer', 'Kavin Kumar', 'Sai Narayan', 'Ravi Sundar', 'Nikhil Das', 'Bala Prasad', 'Arun Nair', 'Sanjay Raj', 'Aditya N', 'Ashwin Mani'],
  },
] as const;

export const playerNames: readonly string[] = teams.flatMap(({ players }) => [...players]);

export type InningsState = {
  number: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  striker: number;
  nonStriker: number;
  freeHit: boolean;
};

export type Outcome = { kind: 'runs'; batRuns: number }
  | { kind: 'wide' }
  | { kind: 'no-ball'; batRuns: number }
  | { kind: 'wicket' };

export function initialInnings(number = 1): InningsState {
  return { number, runs: 0, wickets: 0, legalBalls: 0, completed: false, striker: 0, nonStriker: 1, freeHit: false };
}

export function teamFor(innings: number) {
  return teams[(innings - 1) % teams.length];
}

export function scoreboard(state: InningsState, target: number | null) {
  const team = teamFor(state.number);
  const opponent = teamFor(state.number + 1);
  return {
    innings: state.number,
    matchNumber: Math.ceil(state.number / 2),
    inningsInMatch: (state.number - 1) % 2 + 1,
    battingTeam: team.name,
    battingShortName: team.shortName,
    bowlingTeam: opponent.name,
    bowlingShortName: opponent.shortName,
    runs: state.runs,
    wickets: state.wickets,
    legalBalls: state.legalBalls,
    overs: `${Math.floor(state.legalBalls / ballsPerOver)}.${state.legalBalls % ballsPerOver}`,
    maxOvers: oversPerInnings,
    runRate: state.legalBalls === 0 ? 0 : Number((state.runs * ballsPerOver / state.legalBalls).toFixed(2)),
    target,
    completed: state.completed,
  };
}

export function applyDelivery(state: InningsState, outcome: Outcome, target: number | null) {
  const overNumber = Math.floor(state.legalBalls / ballsPerOver) + 1;
  const batRuns = 'batRuns' in outcome ? outcome.batRuns : 0;
  const extraType = outcome.kind === 'wide' || outcome.kind === 'no-ball' ? outcome.kind : null;
  const extras = extraType === null ? 0 : 1;
  const legal = extraType === null;
  const wicket = outcome.kind === 'wicket' && !state.freeHit;
  const runs = state.runs + batRuns + extras;
  const wickets = state.wickets + Number(wicket);
  const legalBalls = state.legalBalls + Number(legal);
  const completed = wickets === 10 || legalBalls === oversPerInnings * ballsPerOver || (target !== null && runs >= target);
  const batting = teamFor(state.number);
  const bowling = teamFor(state.number + 1);
  const batter = batting.players[state.striker];
  const bowler = bowling.players[bowling.players.length - overNumber];
  let striker = wicket && !completed ? wickets + 1 : state.striker;
  let nonStriker = state.nonStriker;
  const overEnded = legal && legalBalls % ballsPerOver === 0;
  if (batRuns % 2 === 1) [striker, nonStriker] = [nonStriker, striker];
  if (overEnded) [striker, nonStriker] = [nonStriker, striker];

  const next: InningsState = {
    ...state, runs, wickets, legalBalls, completed, striker, nonStriker,
    freeHit: outcome.kind === 'no-ball' || (!legal && state.freeHit),
  };
  return {
    next,
    delivery: { innings: state.number, over: overNumber, batter, bowler, batRuns, extras, extraType, legal, wicket, score: scoreboard(next, target) },
  };
}

export function randomOutcome(random = Math.random): Outcome {
  const roll = random();
  if (roll < 0.06) return { kind: 'wicket' };
  if (roll < 0.09) return { kind: 'wide' };
  if (roll < 0.11) return { kind: 'no-ball', batRuns: random() < 0.25 ? 4 : 0 };
  if (roll < 0.30) return { kind: 'runs', batRuns: 0 };
  if (roll < 0.68) return { kind: 'runs', batRuns: 1 };
  if (roll < 0.82) return { kind: 'runs', batRuns: 2 };
  if (roll < 0.95) return { kind: 'runs', batRuns: 4 };
  return { kind: 'runs', batRuns: 6 };
}
