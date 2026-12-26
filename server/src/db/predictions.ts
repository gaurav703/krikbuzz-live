import type { Pool, PoolClient } from 'pg';
import { buckets, overStatus, pointsFor, type Bucket, type LastDelivery } from '../cricket/predictions.ts';

export type Prediction = { innings: number; over: number; bucket: Bucket; points: number | null; voided: boolean };
export type LeaderboardEntry = { rank: number; userId: string; name: string; points: number; predictions: number; exact: number };
type Submission = { userId: string; matchId: string; innings: number; over: number; bucket: Bucket };
type SubmissionResult = 'accepted' | 'duplicate' | 'locked' | 'not-open' | 'no-match';

export async function submitPrediction(pool: Pool, submission: Submission): Promise<SubmissionResult> {
  const { userId, matchId, innings, over, bucket } = submission;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // The simulator holds FOR UPDATE on this row while it bowls. Fans share the
    // lock with each other, but an over cannot start while one is being accepted.
    const match = await client.query('SELECT 1 FROM matches WHERE id = $1 FOR SHARE', [matchId]);
    let result: SubmissionResult = 'no-match';
    if (match.rowCount) {
      // A separate statement sees any delivery committed while we waited for the lock.
      const { rows: [last] } = await client.query<LastDelivery>(`
        SELECT d.innings, d.over_number AS "over", i.completed
        FROM deliveries d JOIN innings i ON i.match_id = d.match_id AND i.number = d.innings
        WHERE d.match_id = $1 ORDER BY d.seq DESC LIMIT 1
      `, [matchId]);
      const status = overStatus(last, innings, over);
      if (status === 'open') {
        const inserted = await client.query(`
          INSERT INTO predictions (user_id, match_id, innings, over_number, bucket)
          VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING
        `, [userId, matchId, innings, over, bucket]);
        result = inserted.rowCount ? 'accepted' : 'duplicate';
      } else {
        result = status;
      }
    }
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// Runs inside the delivery transaction. Only pending rows change, so repeating
// a settlement cannot award points twice. Returns whether any row was settled.
export async function settleOver(client: PoolClient, matchId: string, innings: number, over: number, inningsCompleted: boolean) {
  const { rows: [{ runs }] } = await client.query<{ runs: number }>(`
    SELECT sum(bat_runs + extras)::integer AS runs FROM deliveries
    WHERE match_id = $1 AND innings = $2 AND over_number = $3
  `, [matchId, innings, over]);
  const scored = await client.query(`
    UPDATE predictions p SET points = award.points
    FROM unnest($4::text[], $5::integer[]) AS award (bucket, points)
    WHERE p.match_id = $1 AND p.innings = $2 AND p.over_number = $3
      AND p.bucket = award.bucket AND p.points IS NULL AND NOT p.voided
  `, [matchId, innings, over, buckets, buckets.map((bucket) => pointsFor(bucket, runs))]);
  let settled = scored.rowCount ?? 0;
  if (inningsCompleted) {
    const voided = await client.query(`
      UPDATE predictions SET voided = true
      WHERE match_id = $1 AND innings = $2 AND over_number > $3 AND points IS NULL AND NOT voided
    `, [matchId, innings, over]);
    settled += voided.rowCount ?? 0;
  }
  return settled > 0;
}

export async function readLeaderboard(pool: Pool, matchId: string) {
  const { rows } = await pool.query<LeaderboardEntry>(`
    SELECT rank() OVER (ORDER BY t.points DESC)::integer AS rank, u.id AS "userId", u.name, t.points, t.predictions, t.exact
    FROM (
      SELECT user_id, coalesce(sum(points), 0)::integer AS points, count(points)::integer AS predictions,
        count(*) FILTER (WHERE points = 10)::integer AS exact
      FROM predictions WHERE match_id = $1 GROUP BY user_id
    ) t JOIN users u ON u.id = t.user_id
    ORDER BY t.points DESC, t.exact DESC, u.name, u.id LIMIT 20
  `, [matchId]);
  return rows;
}

export async function readPredictions(pool: Pool, matchId: string, userId: string) {
  const { rows } = await pool.query<Prediction>(`
    SELECT innings, over_number AS "over", bucket, points, voided FROM predictions
    WHERE match_id = $1 AND user_id = $2 ORDER BY innings DESC, over_number DESC LIMIT 10
  `, [matchId, userId]);
  return rows;
}
