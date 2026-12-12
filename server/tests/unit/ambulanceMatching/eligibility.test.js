import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { AMBULANCE_STATUS, EQUIPMENT } from '../../../src/config/constants.js';
import { Ambulance } from '../../../src/models/index.js';
import { isAmbulanceEligible } from '../../../src/services/ambulanceMatching/eligibility.js';

const NOW = new Date('2026-12-12T10:00:00Z');
const minutesAgo = (m) => new Date(NOW.getTime() - m * 60_000);

// Cardiac-style requirements: ALS + defibrillator + cardiac monitor.
const OPTIONS = {
  minLevel: 'ALS',
  requiredEquipment: [EQUIPMENT.DEFIBRILLATOR, EQUIPMENT.CARDIAC_MONITOR],
  patientCount: 1,
  now: NOW,
  staleMinutes: 10,
};

function ambulance(overrides = {}) {
  return {
    registrationNumber: 'RJ14-TS-0001',
    vehicleLevel: 'ALS',
    equipment: [EQUIPMENT.OXYGEN, EQUIPMENT.DEFIBRILLATOR, EQUIPMENT.CARDIAC_MONITOR],
    patientCapacity: 2,
    status: AMBULANCE_STATUS.AVAILABLE,
    location: { type: 'Point', coordinates: [75.8243, 26.8549] }, // Malviya Nagar, Jaipur
    lastLocationAt: minutesAgo(2),
    ...overrides,
  };
}

describe('isAmbulanceEligible', () => {
  it('accepts a fully eligible plain object', () => {
    expect(isAmbulanceEligible(ambulance(), OPTIONS)).toEqual({ eligible: true, reasons: [] });
  });

  it('accepts a fully eligible Mongoose document', () => {
    const doc = new Ambulance({ ...ambulance(), operatorName: 'Test', driver: new mongoose.Types.ObjectId() });
    expect(isAmbulanceEligible(doc, OPTIONS)).toEqual({ eligible: true, reasons: [] });
  });

  it('accepts a higher level than required', () => {
    expect(isAmbulanceEligible(ambulance({ vehicleLevel: 'MICU' }), OPTIONS).eligible).toBe(true);
  });

  it('NOT_AVAILABLE when the status is not AVAILABLE', () => {
    expect(isAmbulanceEligible(ambulance({ status: AMBULANCE_STATUS.ON_MISSION }), OPTIONS)).toEqual({
      eligible: false,
      reasons: ['NOT_AVAILABLE'],
    });
  });

  it('LEVEL_TOO_LOW when the vehicle level is below the minimum', () => {
    expect(isAmbulanceEligible(ambulance({ vehicleLevel: 'BLS' }), OPTIONS)).toEqual({
      eligible: false,
      reasons: ['LEVEL_TOO_LOW'],
    });
  });

  it('MISSING_EQUIPMENT when any required item is absent', () => {
    expect(isAmbulanceEligible(ambulance({ equipment: [EQUIPMENT.OXYGEN, EQUIPMENT.DEFIBRILLATOR] }), OPTIONS)).toEqual({
      eligible: false,
      reasons: ['MISSING_EQUIPMENT'],
    });
  });

  it('INSUFFICIENT_CAPACITY when patientCount exceeds capacity', () => {
    expect(isAmbulanceEligible(ambulance({ patientCapacity: 1 }), { ...OPTIONS, patientCount: 2 })).toEqual({
      eligible: false,
      reasons: ['INSUFFICIENT_CAPACITY'],
    });
  });

  it('STALE_LOCATION when lastLocationAt is older than the threshold', () => {
    expect(isAmbulanceEligible(ambulance({ lastLocationAt: minutesAgo(11) }), OPTIONS)).toEqual({
      eligible: false,
      reasons: ['STALE_LOCATION'],
    });
  });

  it('NO_LOCATION when there is no valid GeoJSON point', () => {
    expect(isAmbulanceEligible(ambulance({ location: undefined }), OPTIONS)).toEqual({
      eligible: false,
      reasons: ['NO_LOCATION'],
    });
  });

  it('reports every failing reason at once', () => {
    const result = isAmbulanceEligible(
      ambulance({ status: AMBULANCE_STATUS.OFFLINE, vehicleLevel: 'BLS', equipment: [], patientCapacity: 1, lastLocationAt: minutesAgo(60) }),
      { ...OPTIONS, patientCount: 3 },
    );
    expect(result.eligible).toBe(false);
    expect(result.reasons).toEqual(['NOT_AVAILABLE', 'LEVEL_TOO_LOW', 'MISSING_EQUIPMENT', 'INSUFFICIENT_CAPACITY', 'STALE_LOCATION']);
  });
});
