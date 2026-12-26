import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import test from 'node:test';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { createPush } from '../../server/dist/jobs/push.js';

test('push needs all three VAPID settings and signs encrypted messages', async () => {
  const { publicKey, privateKey } = generateVAPIDKeys();
  assert.equal(createPush({ VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey }).publicKey, null);
  await assert.rejects(createPush({}).send());
  const subject = 'mailto:test@example.com';
  assert.equal(createPush({ VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject }).publicKey, publicKey);
  const browser = createECDH('prime256v1');
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/test',
    keys: { p256dh: browser.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
  };
  const { headers, body } = generateRequestDetails(subscription, '{"title":"Wicket!"}', { vapidDetails: { subject, publicKey, privateKey }, TTL: 60, urgency: 'high' });
  assert.match(headers.Authorization, /^vapid t=.+, k=/);
  assert.equal(body.includes('Wicket!'), false);
});
