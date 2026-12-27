import { createServer } from 'node:http';
import { createMatchHub } from './realtime/hub.ts';
import express, { type ErrorRequestHandler } from 'express';
import { fileURLToPath } from 'node:url';
import { createPool } from './db/pool.ts';
import { authRoutes } from './routes/auth.ts';
import { matchRoutes } from './routes/matches.ts';
import { predictionRoutes } from './routes/predictions.ts';
import { startDemoSimulator, type PublishBall } from './cricket/simulator.ts';
import { createGemini } from './ai/gemini.ts';
import { runAsLeader } from './cricket/leader.ts';
import { demoMatchId } from './cricket/rules.ts';
import { startJobWorker } from './jobs/worker.ts';
import { createPush, startPushWorker } from './jobs/push.ts';
import { pushRoutes } from './routes/push.ts';
import { createBus } from './realtime/bus.ts';
import { askRoutes } from './routes/ask.ts';
import { chatRoutes } from './routes/chat.ts';
import { readLeaderboard } from './db/predictions.ts';

const pool = createPool();
const app = express();
const server = createServer(app);
const hub = createMatchHub(server, pool);
const bus = createBus({ hub, pool, url: process.env.REDIS_URL, channel: process.env.REDIS_CHANNEL });
const push = createPush();
const ai = createGemini();
if (!ai.configured) console.warn('GEMINI_API_KEY is not set. Commentary is factual only and chat cannot be moderated, so posting returns 503.');

const publish: PublishBall = (matchId, ball, settled) => {
  bus.publishBall(matchId, ball);
  if (!settled) return;
  readLeaderboard(pool, matchId)
    .then((leaderboard) => bus.broadcast(matchId, { type: 'leaderboard', innings: ball.innings, over: ball.over, leaderboard }))
    .catch((error) => console.error('Leaderboard update failed:', error instanceof Error ? error.message : 'Unknown error'));
};

app.disable('x-powered-by');
// Railway's proxy sets the client address used for the question limit.
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
app.use('/api', express.json({ limit: '8kb' }));
app.get('/api/health', async (_request, response) => {
  try {
    await pool.query('SELECT 1 FROM matches LIMIT 1');
    response.json({ status: 'ok' });
  } catch {
    response.status(503).json({ status: 'unavailable' });
  }
});
app.use('/api/auth', authRoutes(pool));
app.use('/api', pushRoutes(pool, push.publicKey));
app.use('/api/matches', matchRoutes(pool, publish, bus.broadcast, bus.noteVisit), predictionRoutes(pool), chatRoutes(pool, ai, bus.broadcast), askRoutes(pool, ai));
app.use('/api', (_request, response) => response.status(404).json({ error: 'API route not found.' }));
app.use(express.static(fileURLToPath(new URL('../../web/dist/', import.meta.url))));
// A mistyped page address opens the match. Missing files still get a 404.
app.get('/*path', (request, response, next) => {
  if (request.accepts(['html', 'json']) === 'html' && !request.path.includes('.')) response.redirect('/');
  else next();
});

const handleError: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error.type === 'entity.parse.failed') {
    response.status(400).json({ error: 'Invalid JSON body.' });
    return;
  }
  if (error.type === 'entity.too.large') {
    response.status(413).json({ error: 'Request body is too large.' });
    return;
  }
  console.error('Request failed:', error.code ?? error.name);
  response.status(500).json({ error: 'Something went wrong. Try again.' });
};
app.use(handleError);

const port = Number(process.env.PORT ?? 3000);
server.listen(port, '0.0.0.0', () => console.log('Krikbuzz Live listening:', server.address()));
const stopSimulator = runAsLeader(process.env.DATABASE_URL!, () => startDemoSimulator(
  pool, publish,
  (control) => bus.broadcast(demoMatchId, { type: 'control', control }),
  () => bus.isWatched(demoMatchId),
));
const stopJobs = startJobWorker({ pool, ai, hasFans: bus.hasFans, broadcast: bus.broadcast });
const stopPush = startPushWorker({ pool, send: push.send });
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    hub.close();
    const stopped = Promise.all([stopSimulator(), stopJobs(), stopPush()]);
    server.close(() => {
      void stopped.then(() => {
        bus.close();
        return pool.end();
      });
    });
  });
}
