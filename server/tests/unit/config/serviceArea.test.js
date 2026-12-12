import { describe, expect, it } from 'vitest';
import { SERVICE_AREA, isValidLatLng, isWithinServiceArea } from '../../../src/config/serviceArea.js';

describe('Jaipur service area', () => {
  it('is Jaipur and its centre lies inside the bounds', () => {
    expect(SERVICE_AREA.city).toBe('Jaipur');
    expect(isWithinServiceArea(SERVICE_AREA.center)).toBe(true);
  });

  it('accepts Jaipur localities and rejects other cities', () => {
    expect(isWithinServiceArea({ lat: 26.8549, lng: 75.8243 })).toBe(true); // Malviya Nagar
    expect(isWithinServiceArea({ lat: 28.6139, lng: 77.209 })).toBe(false); // Delhi
    expect(isWithinServiceArea({ lat: 26.2389, lng: 73.0243 })).toBe(false); // Jodhpur
  });

  it('rejects invalid coordinates', () => {
    expect(isValidLatLng({ lat: 91, lng: 75 })).toBe(false);
    expect(isValidLatLng({ lat: 26, lng: 181 })).toBe(false);
    expect(isValidLatLng({ lat: '26.9', lng: 75.8 })).toBe(false);
    expect(isValidLatLng({ lat: Number.NaN, lng: 75.8 })).toBe(false);
    expect(isWithinServiceArea(null)).toBe(false);
  });
});
