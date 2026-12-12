import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// Patients have no account. When an emergency is created they receive a random secret token
// (256 bits, base64url). Only its SHA-256 hash is stored, so a database leak does not reveal usable tokens.

export function generateTrackingToken() {
  return randomBytes(32).toString('base64url'); // 43 characters
}

export function hashTrackingToken(token) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Constant-time comparison of a presented token with the stored hash. */
export function verifyTrackingToken(token, storedHash) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 128) return false;
  if (typeof storedHash !== 'string' || !/^[a-f0-9]{64}$/.test(storedHash)) return false;
  const presented = Buffer.from(hashTrackingToken(token), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}
