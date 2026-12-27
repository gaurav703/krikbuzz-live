import type { Pool } from 'pg';
import { settleOver } from '../db/predictions.ts';
import { manualIdleMs, matchBreakMs, type MatchControl } from './control.ts';
import { applyDelivery, ballsPerOver, demoMatchId, initialInnings, randomOutcome, type InningsState, type Outcome } from './rules.ts';

// How often the simulator looks for a changed mode or interval.
const checkMs = 1000;

type Delivery = ReturnType<typeof applyDelivery>['delivery'];
export type Ball = Delivery & { type: 'ball'; seq: number; createdAt: string; commentary: string | null };
export type PublishBall = (matchId: string, ball: Ball, settled: boolean) => void;
type MatchRow = MatchControl & { latest_seq: number; last_delivery_at: Date | null; manual_since: Date | null };
// `resumed` is set when an idle manual match has just gone back to automatic.
type SimulationResult = ({ ball: Ball; settled: boolean } | { ball: null }) & { delay: number; resumed?: MatchControl };

export async function simulateDemoBall(pool: Pool, options: { manual?: boolean; outcome?: Outcome; watched?: () => boolean } = {}): Promise<SimulationResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Automatic ticks and admin requests serialize through the same match row.
    const { rows: [match] } = await client.query<MatchRow>(
      `SELECT latest_seq, last_delivery_at, manual_since, bowling_mode AS mode, ball_interval_seconds AS "intervalSeconds"
      FROM matches WHERE id = $1 FOR UPDATE`, [demoMatchId],
    );
    if (!match) throw new Error('The demo match is missing. Run the database migrations.');
    const { rows: [{ now }] } = await client.query<{ now: Date }>('SELECT clock_timestamp() AS now');
    const { rows: [previous] } = await client.query<InningsState>(`
      SELECT number, runs, wickets, legal_balls AS "legalBalls", completed,
        striker_index AS striker, non_striker_index AS "nonStriker", free_hit AS "freeHit"
      FROM innings WHERE match_id = $1 ORDER BY number DESC LIMIT 1
    `, [demoMatchId]);
    const matchOver = Boolean(previous?.completed) && previous.number % 2 === 0;
    let resumed: MatchControl | undefined;
    if (!options.manual) {
      const lastBallAt = match.last_delivery_at?.getTime() ?? 0;
      const pause = Math.max(match.intervalSeconds * 1000, matchOver ? matchBreakMs : 0);
      let delay = pause - (now.getTime() - lastBallAt);
      if (match.mode === 'manual') {
        delay = manualIdleMs - (now.getTime() - Math.max(lastBallAt, match.manual_since?.getTime() ?? 0));
        if (delay <= 0) {
          await client.query("UPDATE matches SET bowling_mode = 'automatic' WHERE id = $1", [demoMatchId]);
          resumed = { mode: 'automatic', intervalSeconds: match.intervalSeconds };
        }
      }
      // A finished match stays on its result until someone is there to see the next one.
      if (delay > 0 || (matchOver && options.watched?.() === false)) {
        await client.query('COMMIT');
        return { ball: null, delay: delay > 0 ? Math.min(delay, checkMs) : checkMs, resumed };
      }
    }

    const state = previous && !previous.completed ? previous : initialInnings((previous?.number ?? 0) + 1);
    let target: number | null = null;
    if (state.number % 2 === 0) {
      const { rows: [first] } = await client.query<{ runs: number }>(
        'SELECT runs FROM innings WHERE match_id = $1 AND number = $2', [demoMatchId, state.number - 1],
      );
      target = first.runs + 1;
    }

    const { next, delivery } = applyDelivery(state, options.outcome ?? randomOutcome(), target);
    const seq = match.latest_seq + 1;
    await client.query(`
      INSERT INTO innings (match_id, number, runs, wickets, legal_balls, completed, striker_index, non_striker_index, free_hit)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (match_id, number) DO UPDATE SET runs = EXCLUDED.runs, wickets = EXCLUDED.wickets,
        legal_balls = EXCLUDED.legal_balls, completed = EXCLUDED.completed, striker_index = EXCLUDED.striker_index,
        non_striker_index = EXCLUDED.non_striker_index, free_hit = EXCLUDED.free_hit
    `, [demoMatchId, next.number, next.runs, next.wickets, next.legalBalls, next.completed, next.striker, next.nonStriker, next.freeHit]);
    await client.query(`
      INSERT INTO deliveries (match_id, seq, innings, over_number, batter, bowler, bat_runs, extras, legal, wicket, extra_type, score_after, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
    `, [demoMatchId, seq, delivery.innings, delivery.over, delivery.batter, delivery.bowler, delivery.batRuns,
      delivery.extras, delivery.legal, delivery.wicket, delivery.extraType, delivery.score, now]);
    await client.query('UPDATE matches SET latest_seq = $2, last_delivery_at = $3 WHERE id = $1', [demoMatchId, seq, now]);
    await client.query("INSERT INTO jobs (key, kind, payload) VALUES ($1, 'commentary', $2)", [`commentary:${demoMatchId}:${seq}`, { matchId: demoMatchId, seq }]);
    const overEnded = next.completed || (delivery.legal && next.legalBalls % ballsPerOver === 0);
    if (delivery.wicket) {
      await client.query("INSERT INTO jobs (key, kind, payload) VALUES ($1, 'wicket', $2)", [`wicket:${demoMatchId}:${seq}`, { matchId: demoMatchId, seq }]);
    }
    if (next.completed) {
      await client.query("INSERT INTO jobs (key, kind, payload) VALUES ($1, 'recap', $2)", [`recap:${demoMatchId}:${next.number}`, { matchId: demoMatchId, innings: next.number }]);
    }
    const settled = overEnded && await settleOver(client, demoMatchId, delivery.innings, delivery.over, next.completed);
    await client.query('COMMIT');
    return { ball: { ...delivery, type: 'ball', seq, createdAt: now.toISOString(), commentary: null }, settled, delay: checkMs, resumed };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function startDemoSimulator(pool: Pool, publish: PublishBall, onResume: (control: MatchControl) => void, watched: () => boolean) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> = Promise.resolve();

  async function tick() {
    let delay = checkMs;
    try {
      const result = await simulateDemoBall(pool, { watched });
      delay = result.delay;
      if (result.resumed) onResume(result.resumed);
      if (result.ball) publish(demoMatchId, result.ball, result.settled);
    } catch (error) {
      console.error('Demo simulator tick failed:', error instanceof Error ? error.message : 'Unknown error');
    }
    if (!stopped) timer = setTimeout(() => { inFlight = tick(); }, delay);
  }

  inFlight = tick();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await inFlight;
  };
}
