import type { Outcome } from './rules.ts';

export const intervalOptions: readonly number[] = [2, 3, 5, 10, 20, 30];
// A forgotten manual match returns to automatic, so fans never find it frozen for long.
export const manualIdleMs = 10 * 60 * 1000;

// The pause after a finished match. Tests shorten it.
export const matchBreakMs = (Number(process.env.MATCH_BREAK_SECONDS) || 60) * 1000;

export type MatchControl = { mode: 'automatic' | 'manual'; intervalSeconds: number };

const outcomes = new Map<unknown, Outcome>([
  ...[0, 1, 2, 3, 4, 6].map((batRuns): [string, Outcome] => [String(batRuns), { kind: 'runs', batRuns }]),
  ['wide', { kind: 'wide' }],
  ['wicket', { kind: 'wicket' }],
]);

// Without an outcome the ball is random. Returns null for a value that isn't offered.
export function parseOutcome(body: unknown): { outcome?: Outcome } | null {
  const value = (body as { outcome?: unknown } | undefined)?.outcome;
  if (value === undefined) return {};
  const outcome = outcomes.get(value);
  return outcome ? { outcome } : null;
}

export function parseControl(body: unknown): Partial<MatchControl> | null {
  const { mode, intervalSeconds } = (body ?? {}) as Record<string, unknown>;
  if (mode === undefined && intervalSeconds === undefined) return null;
  if (mode !== undefined && mode !== 'automatic' && mode !== 'manual') return null;
  if (intervalSeconds !== undefined && !intervalOptions.includes(intervalSeconds as number)) return null;
  return { mode, intervalSeconds: intervalSeconds as number | undefined };
}
