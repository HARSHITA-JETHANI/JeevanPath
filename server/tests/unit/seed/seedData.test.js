import { describe, expect, it } from 'vitest';
import { isWithinServiceArea } from '../../../src/config/serviceArea.js';
import { DEMO_STALE_REGISTRATIONS, JAIPUR_AMBULANCES } from '../../../scripts/seedData/jaipurAmbulances.js';
import { JAIPUR_HOSPITALS } from '../../../scripts/seedData/jaipurHospitals.js';

describe('Jaipur seed data', () => {
  it('has exactly seven fictional hospitals inside the Jaipur service area', () => {
    expect(JAIPUR_HOSPITALS).toHaveLength(7);
    JAIPUR_HOSPITALS.forEach((h) => {
      expect(h.name).toMatch(/\(Demo\)$/);
      expect(h.address).toContain('Jaipur');
      expect(isWithinServiceArea(h.at)).toBe(true);
      Object.values(h.beds).forEach((b) => expect(b.available).toBeLessThanOrEqual(b.total));
    });
  });

  it('includes the edge cases used in matching demos', () => {
    expect(JAIPUR_HOSPITALS.some((h) => !h.acceptingEmergencies)).toBe(true);
    expect(JAIPUR_HOSPITALS.some((h) => h.beds.icu.total > 0 && h.beds.icu.available === 0)).toBe(true);
    expect(JAIPUR_HOSPITALS.some((h) => h.beds.emergency.total > 0 && h.beds.emergency.available === 0)).toBe(true);
  });

  it('has fourteen ambulances: 5 BLS, 6 ALS, 3 MICU, all inside Jaipur', () => {
    expect(JAIPUR_AMBULANCES).toHaveLength(14);
    const count = (level) => JAIPUR_AMBULANCES.filter((a) => a.vehicleLevel === level).length;
    expect([count('BLS'), count('ALS'), count('MICU')]).toEqual([5, 6, 3]);
    JAIPUR_AMBULANCES.forEach((a) => expect(isWithinServiceArea(a.at)).toBe(true));
    expect(DEMO_STALE_REGISTRATIONS).toHaveLength(2);
  });

  it('uses unique registrations and unique login emails', () => {
    const registrations = JAIPUR_AMBULANCES.map((a) => a.registrationNumber);
    const emails = [...JAIPUR_AMBULANCES.map((a) => a.driver.email), ...JAIPUR_HOSPITALS.map((h) => h.staff.email)];
    expect(new Set(registrations).size).toBe(registrations.length);
    expect(new Set(emails).size).toBe(emails.length);
    emails.forEach((e) => expect(e).toMatch(/@jeevanpath\.test$/));
  });
});
