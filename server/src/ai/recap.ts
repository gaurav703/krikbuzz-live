import type { Fact } from '../cricket/recap.ts';
import type { Ai } from './gemini.ts';

const system = `You edit cricket innings recaps. The input is a JSON list of true facts about one completed innings, each with an id.
Return the ids of the three facts that tell the most interesting story of this innings, most important first. Use each id once.`;

// Returns null unless the model picks exactly three different known facts.
export async function pickHighlights(ai: Ai, facts: Fact[]) {
  const schema = {
    type: 'object',
    properties: { highlights: { type: 'array', items: { type: 'string', enum: facts.map(({ id }) => id) }, minItems: 3, maxItems: 3 } },
    required: ['highlights'],
  };
  const result = await ai.generate({ system, input: JSON.stringify(facts), schema, timeoutMs: 6000 }) as { highlights?: unknown } | null;
  const ids = result?.highlights;
  if (!Array.isArray(ids) || ids.length !== 3 || new Set(ids).size !== 3) return null;
  const chosen = ids.flatMap((id) => facts.find((fact) => fact.id === id)?.text ?? []);
  return chosen.length === 3 ? chosen : null;
}
