import express, { type ErrorRequestHandler } from 'express';
import { fileURLToPath } from 'node:url';
import { createPool } from './db/pool.ts';
import { authenticatedUser, authRoutes } from './routes/auth.ts';

const pool = createPool();
const app = express();
app.disable('x-powered-by');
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
app.get('/api/matches', async (_request, response) => {
  const { rows } = await pool.query('SELECT id, name FROM matches ORDER BY id');
  response.json({ matches: rows });
});
app.post('/api/matches/:id/simulate', async (request, response) => {
  const user = await authenticatedUser(pool, request);
  if (!user) {
    response.status(401).json({ error: 'Log in to continue.' });
    return;
  }
  if (user.role !== 'admin') {
    response.status(403).json({ error: 'Admin access required.' });
    return;
  }
  response.status(501).json({ error: 'The simulator is scheduled for Phase 2.' });
});
app.use('/api', (_request, response) => response.status(404).json({ error: 'API route not found.' }));
app.use(express.static(fileURLToPath(new URL('../../web/dist/', import.meta.url))));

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
const server = app.listen(port, '0.0.0.0', () => console.log('Krikbuzz Live listening:', server.address()));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => void pool.end()));
}
