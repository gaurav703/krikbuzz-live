import assert from 'node:assert/strict';
import test from 'node:test';
import { applyDelivery, initialInnings, scoreboard } from '../../server/dist/cricket/rules.js';

const runs = (batRuns) => ({ kind: 'runs', batRuns });

test('wides and no-balls increase runs without advancing legal overs', () => {
  const start = { ...initialInnings(), runs: 10, legalBalls: 5 };
  const wide = applyDelivery(start, { kind: 'wide' }, null);
  assert.equal(wide.next.runs, 11);
  assert.equal(wide.delivery.score.overs, '0.5');
  assert.equal(wide.delivery.over, 1);
  assert.equal(wide.delivery.score.runRate, 13.2);
  assert.equal(wide.delivery.legal, false);

  const noBall = applyDelivery(wide.next, { kind: 'no-ball', batRuns: 4 }, null);
  assert.equal(noBall.next.runs, 16);
  assert.equal(noBall.next.legalBalls, 5);
  assert.equal(noBall.delivery.extras, 1);
  assert.equal(noBall.next.freeHit, true);

  const extra = applyDelivery(noBall.next, { kind: 'wide' }, null);
  assert.equal(extra.next.freeHit, true);
  const freeHit = applyDelivery(extra.next, { kind: 'wicket' }, null);
  assert.equal(freeHit.delivery.wicket, false);
  assert.equal(freeHit.next.freeHit, false);
  assert.equal(freeHit.delivery.score.overs, '1.0');
  assert.equal(freeHit.delivery.score.runRate, 17);
  const next = applyDelivery(freeHit.next, { kind: 'wicket' }, null);
  assert.equal(next.delivery.over, 2);
  assert.equal(next.delivery.score.overs, '1.1');
  assert.equal(next.delivery.wicket, true);
  assert.equal(next.delivery.score.wickets, 1);
  assert.equal(next.delivery.score.runRate, 14.57);
});

test('strike persists across singles and ends of overs', () => {
  const start = { ...initialInnings(), legalBalls: 4 };
  const single = applyDelivery(start, runs(1), null);
  const overEnd = applyDelivery(single.next, runs(0), null);
  const next = applyDelivery(overEnd.next, runs(0), null);
  assert.notEqual(single.delivery.batter, overEnd.delivery.batter);
  assert.equal(single.delivery.batter, next.delivery.batter);
  assert.notEqual(overEnd.delivery.bowler, next.delivery.bowler);
});

test('innings finish after five overs, all out, or a successful chase', () => {
  assert.equal(scoreboard(initialInnings(), null).runRate, 0);
  const full = applyDelivery({ ...initialInnings(), legalBalls: 29 }, runs(4), null);
  assert.equal(full.next.completed, true);
  assert.equal(full.delivery.score.overs, '5.0');
  const allOut = applyDelivery({ ...initialInnings(), wickets: 9 }, { kind: 'wicket' }, null);
  assert.equal(allOut.next.completed, true);
  assert.equal(allOut.next.wickets, 10);
  const chase = applyDelivery({ ...initialInnings(2), runs: 60 }, { kind: 'wide' }, 61);
  assert.equal(chase.next.completed, true);
  assert.equal(chase.next.legalBalls, 0);
  assert.equal(chase.delivery.score.target, 61);
  assert.notEqual(full.delivery.score.battingTeam, chase.delivery.score.battingTeam);
  assert.equal(scoreboard(initialInnings(3), null).matchNumber, 2);
});
