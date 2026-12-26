// Stands in for the Gemini Interactions API. Run directly for manual checks:
//   PORT=4010 node tests/support/fake-gemini.mjs
import { createServer } from 'node:http';

export function reply(value) {
  return { status: 200, body: { status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(value) }] }] } };
}

export function fakeGemini(respond) {
  return createServer(async (request, response) => {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const { status, body } = await respond(JSON.parse(raw), request);
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
}

if (process.argv[1] === import.meta.filename) {
  fakeGemini(({ input, response_format: { schema } }) => {
    if (schema.properties.verdict) return reply({ verdict: /rubbish human/i.test(input) ? 'block' : 'allow' });
    if (schema.properties.reaction) return reply({ reaction: 'What a moment in this contest!' });
    if (schema.properties.highlights) return reply({ highlights: ['biggest_over', 'boundaries', 'total'] });
    const topic = /scorer/i.test(input) ? 'top_scorer' : /rate/i.test(input) ? 'run_rate' : /over/i.test(input) ? 'last_over' : 'unsupported';
    return reply({ topic, scope: 'match', player: 'none' });
  }).listen(Number(process.env.PORT ?? 4010), '127.0.0.1', () => console.log('Fake Gemini ready'));
}
