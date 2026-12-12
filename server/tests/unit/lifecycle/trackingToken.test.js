import { describe, expect, it } from 'vitest';
import {
  generateTrackingToken,
  hashTrackingToken,
  verifyTrackingToken,
} from '../../../src/services/lifecycle/trackingToken.js';
import { PUBLIC_ID_PATTERN, generatePublicId } from '../../../src/utils/publicId.js';

describe('tracking token', () => {
  it('generates long, unique, URL-safe tokens', () => {
    const tokens = new Set(Array.from({ length: 200 }, generateTrackingToken));
    expect(tokens.size).toBe(200);
    tokens.forEach((t) => expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/));
  });

  it('stores a SHA-256 hash, not the token', () => {
    const token = generateTrackingToken();
    const hash = hashTrackingToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(token);
  });

  it('verifies only the matching token', () => {
    const token = generateTrackingToken();
    const hash = hashTrackingToken(token);
    expect(verifyTrackingToken(token, hash)).toBe(true);
    expect(verifyTrackingToken(generateTrackingToken(), hash)).toBe(false);
    expect(verifyTrackingToken(undefined, hash)).toBe(false);
    expect(verifyTrackingToken('short', hash)).toBe(false);
    expect(verifyTrackingToken(token, 'not-a-hash')).toBe(false);
  });
});

describe('public emergency ID', () => {
  it('has the JVP-XXXXXX format without look-alike characters', () => {
    for (let i = 0; i < 200; i += 1) {
      const id = generatePublicId();
      expect(id).toMatch(PUBLIC_ID_PATTERN);
      expect(id.slice(4)).not.toMatch(/[01ILO]/);
    }
  });
});
