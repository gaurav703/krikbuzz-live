import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';

const base = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';

async function snapshot() {
  const response = await fetch(`${base}/api/matches`);
  assert.equal(response.status, 200);
  return (await response.json()).matches.find(({ id }) => id === 'demo');
}

async function deliveriesSince(since) {
  const response = await fetch(`${base}/api/matches/demo/balls?since=${since}`);
  assert.equal(response.status, 200);
  return (await response.json()).balls;
}

test('automatic demo deliveries have ordered sequence numbers and matching score snapshots', async () => {
  const before = await snapshot();
  assert.ok(Number.isInteger(before.latestSeq));
  // A finished match rests for up to a minute before the next one.
  const deadline = Date.now() + 70000;
  let balls;
  do {
    await setTimeout(125);
    balls = await deliveriesSince(before.latestSeq);
  } while (!balls.length && Date.now() < deadline);
  assert.ok(balls.length, 'Expected the demo simulator to produce a delivery without an admin request');

  let previous = before.score;
  for (const [index, ball] of balls.entries()) {
    assert.equal(ball.type, 'ball');
    assert.equal(ball.seq, before.latestSeq + index + 1);
    const sameInnings = previous.innings === ball.innings;
    assert.equal(ball.score.runs, (sameInnings ? previous.runs : 0) + ball.batRuns + ball.extras);
    assert.equal(ball.score.legalBalls, (sameInnings ? previous.legalBalls : 0) + Number(ball.legal));
    assert.equal(ball.score.wickets, (sameInnings ? previous.wickets : 0) + Number(ball.wicket));
    previous = ball.score;
  }
  const history = await deliveriesSince(before.latestSeq);
  // Commentary is added after the ball, so it may appear between the two reads.
  const facts = ({ commentary, ...ball }) => ball;
  assert.deepEqual(history.slice(0, balls.length).map(facts), balls.map(facts));
  assert.deepEqual(await deliveriesSince(2147483647), []);
});

test('history validates the sequence cursor and match id', async () => {
  for (const cursor of ['-1', '1.5', '9007199254740993', '1&since=2']) {
    const response = await fetch(`${base}/api/matches/demo/balls?since=${cursor}`);
    assert.equal(response.status, 400);
  }
  assert.equal((await fetch(`${base}/api/matches/missing/balls?since=0`)).status, 404);
});
