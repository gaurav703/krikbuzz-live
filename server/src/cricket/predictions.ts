import { oversPerInnings } from './rules.ts';

export const buckets = ['0-5', '6-10', '11+'] as const;
export type Bucket = typeof buckets[number];
export type LastDelivery = { innings: number; over: number; completed: boolean };

export function bucketFor(runs: number): Bucket {
  if (runs <= 5) return '0-5';
  return runs <= 10 ? '6-10' : '11+';
}

export function pointsFor(guess: Bucket, runs: number) {
  const distance = Math.abs(buckets.indexOf(guess) - buckets.indexOf(bucketFor(runs)));
  return [10, 3, 0][distance];
}

// The latest delivery decides which overs have started, so a wide or no-ball
// locks its over in the same way as a legal ball.
export function overStatus(last: LastDelivery | undefined, innings: number, over: number): 'open' | 'locked' | 'not-open' {
  const current = last?.innings ?? 1;
  if (innings < current) return 'locked';
  if (last && innings === current && (last.completed || over <= last.over)) return 'locked';
  if (innings > current + 1 || over > oversPerInnings) return 'not-open';
  return 'open';
}
