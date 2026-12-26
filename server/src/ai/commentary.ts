import type { Ball } from '../cricket/simulator.ts';
import type { Ai } from './gemini.ts';

const system = `You add colour to live cricket commentary. The input is JSON describing one delivery. The app already prints the facts before your sentence.
Write one short reaction sentence of at most 90 characters that fits the outcome.
Do not mention numbers, scores, names, teams, the type of shot, where the ball went, fielders, the pitch, the crowd, records, or earlier and future balls. Do not name the outcome itself.`;
const schema = { type: 'object', properties: { reaction: { type: 'string' } }, required: ['reaction'] };

// The model never states facts. Anything that sounds like one is rejected.
const factual = new RegExp(`\\b(?:${[
  'zero|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|sixth|last|next|previous|again|another',
  'fours|sixes|boundary|boundaries|maximum|wickets?|out|gone|dismiss\\w*|bowled|caught|catch\\w*|lbw|stump\\w*|run|runs|single|double|dot|wide|no-ball|extras?|free|hit|duck|fifty|century|hat-trick|record',
  'drive\\w*|drove|pull\\w*|hook\\w*|cut|cuts|sweep\\w*|swept|flick\\w*|glance\\w*|loft\\w*|edge\\w*|yorker|bouncer|googly|spin\\w*|swing\\w*|seam\\w*|full|short',
  'cover|covers|point|midwicket|mid-\\w+|slips?|gully|fine|square|leg|off|long-\\w+|ropes?|stands?|keeper|fielder\\w*|umpire|crowd|pitch',
].join('|')})\\b`, 'i');

export function validReaction(value: unknown, ball: Ball): value is string {
  if (typeof value !== 'string' || value.length < 5 || value.length > 100) return false;
  if (!/^[A-Za-z ,.!?'’-]+$/.test(value) || factual.test(value)) return false;
  const names = [ball.batter, ball.bowler, ball.score.battingTeam, ball.score.bowlingTeam].flatMap((name) => name.toLowerCase().split(' '));
  const words = value.toLowerCase().match(/[a-z]+/g) ?? [];
  return !words.some((word) => names.includes(word));
}

export function factualLine(ball: Ball) {
  const total = ball.batRuns + ball.extras;
  const runs = `${total} ${total === 1 ? 'run' : 'runs'}`;
  const score = `${ball.score.battingTeam} are ${ball.score.runs}/${ball.score.wickets}`;
  let outcome = runs;
  if (ball.wicket) outcome = `OUT! ${score}`;
  else if (ball.extraType === 'wide') outcome = 'wide, 1 extra';
  else if (ball.extraType === 'no-ball') outcome = `no-ball, ${runs}`;
  else if (total === 0) outcome = 'no run';
  else if (total === 4) outcome = 'FOUR';
  else if (total === 6) outcome = 'SIX';
  return `${ball.bowler} to ${ball.batter}: ${outcome}.`;
}

// Returns null when the model's sentence fails validation.
export async function aiLine(ai: Ai, ball: Ball) {
  const facts = { batRuns: ball.batRuns, extras: ball.extras, extraType: ball.extraType, wicket: ball.wicket };
  const result = await ai.generate({ system, input: JSON.stringify(facts), schema, timeoutMs: 4000 }) as { reaction?: unknown } | null;
  const reaction = typeof result?.reaction === 'string' ? result.reaction.trim() : null;
  return validReaction(reaction, ball) ? `${factualLine(ball)} ${reaction}` : null;
}
