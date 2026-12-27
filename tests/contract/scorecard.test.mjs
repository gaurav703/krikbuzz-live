import assert from 'node:assert/strict';
import test from 'node:test';

const base = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';

test('the public scorecard matches the stored balls', async () => {
  const response = await fetch(`${base}/api/matches/demo/scorecard`);
  assert.equal(response.status, 200);
  const { scorecard } = await response.json();
  assert.equal(scorecard.innings.length, 2);
  const { balls } = await (await fetch(`${base}/api/matches/demo/balls?since=${Math.max(0, scorecard.seq - 150)}`)).json();
  assert.ok(scorecard.seq > 0);
  for (const innings of scorecard.innings) {
    const own = balls.filter((ball) => ball.innings === innings.innings && ball.seq <= scorecard.seq);
    assert.equal(innings.started, own.length > 0);
    if (!own.length) continue;
    const { score } = own.at(-1);
    assert.deepEqual([innings.team, innings.runs, innings.wickets, innings.overs], [score.battingTeam, score.runs, score.wickets, score.overs]);
    assert.equal(innings.batting.reduce((sum, { runs }) => sum + runs, innings.extras.total), score.runs);
    assert.equal(innings.bowling.reduce((sum, { runs }) => sum + runs, 0), score.runs);
  }
  assert.equal((await fetch(`${base}/api/matches/missing/scorecard`)).status, 404);
});
