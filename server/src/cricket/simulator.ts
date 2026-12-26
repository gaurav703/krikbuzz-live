import type { Pool } from 'pg';
import { settleOver } from '../db/predictions.ts';
import { applyDelivery, ballsPerOver, demoMatchId, initialInnings, randomOutcome, type InningsState, type Outcome } from './rules.ts';

export const deliveryIntervalMs = 2000;

type Delivery = ReturnType<typeof applyDelivery>['delivery'];
export type Ball = Delivery & { type: 'ball'; seq: number; createdAt: string; commentary: string | null };
export type PublishBall = (matchId: string, ball: Ball, settled: boolean) => void;
type MatchRow = { latest_seq: number; last_delivery_at: Date | null };
type SimulationResult = { ball: Ball; settled: boolean; delay: number } | { ball: null; delay: number };

export async function simulateDemoBall(pool: Pool, options: { manual?: boolean; outcome?: Outcome } = {}): Promise<SimulationResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Automatic ticks and admin requests serialize through the same match row.
    const { rows: [match] } = await client.query<MatchRow>(
      'SELECT latest_seq, last_delivery_at FROM matches WHERE id = $1 FOR UPDATE', [demoMatchId],
    );
    if (!match) throw new Error('The demo match is missing. Run the database migrations.');
    const { rows: [{ now }] } = await client.query<{ now: Date }>('SELECT clock_timestamp() AS now');
    if (!options.manual && match.last_delivery_at) {
      const delay = deliveryIntervalMs - (now.getTime() - match.last_delivery_at.getTime());
      if (delay > 0) {
        await client.query('COMMIT');
        return { ball: null, delay };
      }
    }

    const { rows: [previous] } = await client.query<InningsState>(`
      SELECT number, runs, wickets, legal_balls AS "legalBalls", completed,
        striker_index AS striker, non_striker_index AS "nonStriker", free_hit AS "freeHit"
      FROM innings WHERE match_id = $1 ORDER BY number DESC LIMIT 1
    `, [demoMatchId]);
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
    return { ball: { ...delivery, type: 'ball', seq, createdAt: now.toISOString(), commentary: null }, settled, delay: deliveryIntervalMs };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function startDemoSimulator(pool: Pool, publish: PublishBall) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> = Promise.resolve();

  async function tick() {
    let delay = deliveryIntervalMs;
    try {
      const result = await simulateDemoBall(pool);
      delay = result.delay;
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
