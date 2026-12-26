import { setTimeout as delay } from 'node:timers/promises';

export type AiFailure = 'blocked' | 'rate-limited' | 'unavailable';
export type AiRequest = { system: string; input: string; schema: object; timeoutMs: number };
export type Ai = { configured: boolean; generate: (request: AiRequest) => Promise<unknown> };

export class AiError extends Error {
  readonly kind: AiFailure;
  constructor(kind: AiFailure, detail: string) {
    super(`${kind}: ${detail}`);
    this.kind = kind;
  }
}

const retryDelayMs = 1000;

// For requests a fan is waiting on. Rate limits and slow replies are often brief, so try once more.
export async function retryOnce<T>(ai: Ai, ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (error) {
    if (!(error instanceof AiError) || error.kind === 'blocked' || !ai.configured) throw error;
    await delay(retryDelayMs);
    return ask();
  }
}

const safetyCodes = new Set(['safety', 'jailbreak', 'prohibited_content', 'blocklist']);

type Interaction = {
  status?: string;
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
  error?: { code?: string };
};

// Uses the Gemini Interactions API. Every request asks for schema-constrained
// JSON, and callers still validate what comes back.
export function createGemini(env: NodeJS.ProcessEnv = process.env): Ai {
  const key = env.GEMINI_API_KEY;
  const model = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const url = env.GEMINI_API_URL || 'https://generativelanguage.googleapis.com/v1beta/interactions';

  async function generate({ system, input, schema, timeoutMs }: AiRequest) {
    if (!key) throw new AiError('unavailable', 'GEMINI_API_KEY is not set');
    let status: number;
    let body: Interaction;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, 'Api-Revision': '2026-05-20' },
        body: JSON.stringify({
          model,
          system_instruction: system,
          input,
          store: false,
          generation_config: { thinking_level: 'minimal' },
          response_format: { type: 'text', mime_type: 'application/json', schema },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = response.status;
      body = await response.json() as Interaction;
    } catch (error) {
      throw new AiError('unavailable', error instanceof Error ? error.name : 'request failed');
    }
    const code = body?.error?.code ?? '';
    if (safetyCodes.has(code)) throw new AiError('blocked', code);
    if (status === 429) throw new AiError('rate-limited', code || 'HTTP 429');
    if (status !== 200 || body?.status !== 'completed') throw new AiError('unavailable', code || body?.status || `HTTP ${status}`);
    const text = (body.steps ?? [])
      .filter(({ type }) => type === 'model_output')
      .flatMap(({ content }) => content ?? [])
      .map((part) => part.text ?? '')
      .join('');
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new AiError('unavailable', 'response was not JSON');
    }
  }

  return { configured: Boolean(key), generate };
}
