import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(argon2);
// Store the scheme alongside the hash so a future scheme can verify existing accounts.
const scheme = 'argon2id-v1';
const parameters = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

export async function hashPassword(password: string) {
  const nonce = randomBytes(16);
  const digest = await derive('argon2id', { ...parameters, message: password, nonce });
  return [scheme, nonce.toString('base64url'), digest.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, encoded: string) {
  const [version, salt, digest] = encoded.split('$');
  if (version !== scheme || !salt || !digest) return false;
  const nonce = Buffer.from(salt, 'base64url');
  const expected = Buffer.from(digest, 'base64url');
  if (nonce.length !== 16 || expected.length !== parameters.tagLength) return false;
  const received = await derive('argon2id', { ...parameters, message: password, nonce });
  return timingSafeEqual(expected, received);
}

export function validPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= 12 && Buffer.byteLength(password) <= 256;
}

export function normalizeEmail(value: unknown) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
