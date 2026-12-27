import assert from 'node:assert/strict';
import test from 'node:test';
import { applyDelivery, initialInnings, randomOutcome } from '../../server/dist/cricket/rules.js';
import { buildScorecard } from '../../server/dist/cricket/scorecard.js';

const run = (batRuns) => ({ kind: 'runs', batRuns });
const wicket = { kind: 'wicket' };

function play(outcomes, { number = 1, target = null, balls = [] } = {}) {
  let state = initialInnings(number);
  for (const outcome of outcomes) {
    const { next, delivery } = applyDelivery(state, outcome, target);
    balls.push({ ...delivery, seq: balls.length + 1 });
    state = next;
    if (next.completed) break;
  }
  return { state, balls };
}

test('the scorecard counts balls faced, bowling figures and dismissals', () => {
  // Rao: 4, wide, no-ball hit for 4, out on the free hit (stands), 1. Shah: out. Patil: 6.
  const { balls } = play([run(4), { kind: 'wide' }, { kind: 'no-ball', batRuns: 4 }, wicket, run(1), wicket, run(6), run(0), run(2)]);
  const { innings: [first, second], seq, matchNumber } = buildScorecard(balls);
  assert.deepEqual([seq, matchNumber], [9, 1]);
  assert.deepEqual([first.runs, first.wickets, first.overs], [19, 1, '1.1']);
  assert.deepEqual(first.extras, { total: 2, wides: 1, noBalls: 1 });
  assert.deepEqual(first.batting, [
    // The wide isn't a ball faced. The no-ball is.
    { name: 'Arjun Rao', runs: 11, balls: 5, fours: 2, sixes: 0, strikeRate: 220, outTo: null },
    { name: 'Dev Shah', runs: 0, balls: 1, fours: 0, sixes: 0, strikeRate: 0, outTo: 'Ashwin Mani' },
    { name: 'Rohan Patil', runs: 6, balls: 2, fours: 0, sixes: 1, strikeRate: 300, outTo: null },
  ]);
  assert.equal(first.yetToBat.length, 8);
  assert.deepEqual(first.bowling, [
    { name: 'Ashwin Mani', overs: '1.0', runs: 17, wickets: 1, economy: 17 },
    { name: 'Aditya N', overs: '0.1', runs: 2, wickets: 0, economy: 12 },
  ]);
  assert.deepEqual(first.fallOfWickets, [{ name: 'Dev Shah', runs: 11, wickets: 1, overs: '0.4' }]);
  assert.deepEqual([second.started, second.batting, second.yetToBat.length], [false, [], 11]);
});

test('the next batter is not shown when a wicket ends the innings', () => {
  const lastBall = buildScorecard(play([...Array(29).fill(run(0)), wicket]).balls).innings[0];
  assert.deepEqual([lastBall.completed, lastBall.batting.length, lastBall.yetToBat.length], [true, 2, 9]);
  const allOut = buildScorecard(play(Array(10).fill(wicket)).balls).innings[0];
  assert.deepEqual([allOut.batting.length, allOut.yetToBat.length, allOut.wickets], [11, 0, 10]);
  assert.equal(allOut.batting.filter(({ outTo }) => outTo === null).length, 1);
});

test('runs by over include extras and split wickets by over', () => {
  const { balls } = play([run(4), { kind: 'wide' }, run(0), wicket, run(1), run(0), run(0), run(6)]);
  assert.deepEqual(buildScorecard(balls).innings[0].runsByOver, [{ over: 1, runs: 6, wickets: 1 }, { over: 2, runs: 6, wickets: 0 }]);
});

test('the player of the match has the most points once the match is over', () => {
  const chase = (first, second) => {
    const one = play(first);
    return play(second, { number: 2, target: one.state.runs + 1, balls: one.balls });
  };
  const dots = Array(30).fill(run(0));
  // Hari Raman makes 6 in a chase of 1.
  assert.deepEqual(buildScorecard(chase(dots, [run(6)]).balls).playerOfTheMatch, { name: 'Hari Raman', team: 'CHE', figures: '6 runs from 1 ball' });
  // Avi Joshi bowls the first over and takes 2 wickets, worth more than anyone's runs.
  const defended = chase([run(4), ...dots.slice(1)], [wicket, wicket, ...dots.slice(2)]);
  assert.deepEqual(buildScorecard(defended.balls).playerOfTheMatch, { name: 'Avi Joshi', team: 'MUM', figures: '2 wickets for 0 runs' });
  assert.equal(buildScorecard(chase(dots, dots).balls).playerOfTheMatch, null, 'Nobody stood out');
  assert.equal(buildScorecard(chase(dots, [run(0)]).balls).playerOfTheMatch, null, 'The match is still on');
});

test('batting, extras and bowling always add up to the score', () => {
  assert.equal(buildScorecard([]).innings[0].started, false);
  for (let match = 0; match < 300; match++) {
    const number = match * 2 + 1;
    const first = play(Array.from({ length: 400 }, () => randomOutcome()), { number });
    const { balls } = play(Array.from({ length: 400 }, () => randomOutcome()), { number: number + 1, target: first.state.runs + 1, balls: first.balls });
    const card = buildScorecard(balls);
    assert.equal(card.matchNumber, match + 1);
    for (const innings of card.innings) {
      const total = (rows) => rows.reduce((sum, { runs }) => sum + runs, 0);
      assert.equal(total(innings.batting) + innings.extras.total, innings.runs);
      assert.equal(total(innings.bowling), innings.runs);
      assert.equal(total(innings.runsByOver), innings.runs);
      assert.equal(innings.bowling.reduce((sum, bowler) => sum + bowler.wickets, 0), innings.wickets);
      assert.equal(innings.batting.filter(({ outTo }) => outTo).length, innings.wickets);
      assert.equal(innings.batting.length + innings.yetToBat.length, 11);
      const batted = new Set(balls.filter((ball) => ball.innings === innings.innings).map(({ batter }) => batter));
      for (const name of batted) assert.ok(innings.batting.some((batter) => batter.name === name), `${name} batted but isn't listed`);
    }
  }
});
