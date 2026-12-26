import { Router } from 'express';
import type { Pool } from 'pg';
import { createAddressLimit } from './rate-limit.ts';

// The server posts to whatever address a browser registers, so accept only real push services.
const pushHosts = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/];

export function validEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.port && !url.username && pushHosts.some((host) => host.test(url.hostname));
}

const validKey = (value: unknown, bytes: number): value is string => typeof value === 'string'
  && /^[A-Za-z0-9_-]+=*$/.test(value) && Buffer.from(value, 'base64url').length === bytes;

export function pushRoutes(pool: Pool, publicKey: string | null) {
  const router = Router();
  const allowed = createAddressLimit(20, 60_000);

  router.get('/push/key', (_request, response) => { response.json({ publicKey }); });

  router.post('/matches/:id/push-subscriptions', async (request, response) => {
    if (!publicKey) {
      response.status(503).json({ error: 'Wicket alerts aren’t set up on this server.' });
      return;
    }
    if (!allowed(request, response)) return;
    const { endpoint, keys } = request.body ?? {};
    if (!validEndpoint(endpoint) || !validKey(keys?.p256dh, 65) || !validKey(keys?.auth, 16)) {
      response.status(400).json({ error: 'That browser subscription isn’t supported.' });
      return;
    }
    if (!(await pool.query('SELECT 1 FROM matches WHERE id = $1', [request.params.id])).rowCount) {
      response.status(404).json({ error: 'Match not found.' });
      return;
    }
    await pool.query(`
      INSERT INTO push_subscriptions (match_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
      ON CONFLICT (endpoint) DO UPDATE SET match_id = EXCLUDED.match_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth
    `, [request.params.id, endpoint, keys.p256dh, keys.auth]);
    response.sendStatus(204);
  });

  // The endpoint is a long secret known only to the browser and its push service.
  router.delete('/matches/:id/push-subscriptions', async (request, response) => {
    const endpoint: unknown = request.body?.endpoint;
    if (typeof endpoint === 'string') await pool.query('DELETE FROM push_subscriptions WHERE match_id = $1 AND endpoint = $2', [request.params.id, endpoint]);
    response.sendStatus(204);
  });

  return router;
}
