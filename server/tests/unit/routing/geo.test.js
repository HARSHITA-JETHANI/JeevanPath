import { describe, expect, it } from 'vitest';
import { haversineMeters } from '../../../src/services/routing/geo.js';

const JAIPUR_CENTER = { lat: 26.9124, lng: 75.7873 };
const MALVIYA_NAGAR = { lat: 26.8549, lng: 75.8243 };

describe('haversineMeters', () => {
  it('matches a known Jaipur distance within 1%', () => {
    // Reference great-circle distance Jaipur centre -> Malviya Nagar is about 7.37 km.
    const expected = 7372;
    const actual = haversineMeters(JAIPUR_CENTER, MALVIYA_NAGAR);
    expect(Math.abs(actual - expected) / expected).toBeLessThan(0.01);
  });

  it('is symmetric', () => {
    expect(haversineMeters(JAIPUR_CENTER, MALVIYA_NAGAR)).toBeCloseTo(haversineMeters(MALVIYA_NAGAR, JAIPUR_CENTER), 6);
  });

  it('is zero for the same point', () => {
    expect(haversineMeters(JAIPUR_CENTER, { ...JAIPUR_CENTER })).toBe(0);
  });
});
