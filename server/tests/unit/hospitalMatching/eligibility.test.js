import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { Hospital } from '../../../src/models/index.js';
import { checkHospitalEligibility } from '../../../src/services/hospitalMatching/eligibility.js';
import { ApiError } from '../../../src/utils/ApiError.js';

const beds = (overrides = {}) => ({
  emergency: { total: 10, available: 5 },
  general: { total: 20, available: 10 },
  icu: { total: 4, available: 2 },
  nicu: { total: 0, available: 0 },
  ...overrides,
});

// A hospital that satisfies CARDIAC (CARDIOLOGY + ICU facility + free ICU beds).
const cardiacHospital = (overrides = {}) => ({
  _id: new mongoose.Types.ObjectId(),
  name: 'Test Heart Hospital (Demo)',
  acceptingEmergencies: true,
  specialties: ['CARDIOLOGY', 'GENERAL_EMERGENCY'],
  facilities: ['ICU', 'CATH_LAB'],
  beds: beds(),
  ...overrides,
});

const check = (hospital, options = {}) => checkHospitalEligibility(hospital, { category: 'CARDIAC', patientCount: 1, ...options });

describe('checkHospitalEligibility', () => {
  it('accepts a hospital that passes every hard filter', () => {
    expect(check(cardiacHospital())).toEqual({ eligible: true, reasons: [], codes: [] });
  });

  it('accepts a Mongoose document', () => {
    const doc = new Hospital({ ...cardiacHospital(), address: 'Test Road, Jaipur', phone: '+919000000999', location: { type: 'Point', coordinates: [75.8, 26.9] } });
    expect(check(doc).eligible).toBe(true);
  });

  it('rejects a hospital that is not accepting emergencies', () => {
    const result = check(cardiacHospital({ acceptingEmergencies: false }));
    expect(result).toMatchObject({ eligible: false, codes: ['NOT_ACCEPTING'] });
    expect(result.reasons).toEqual(['Not accepting emergencies right now']);
  });

  it('rejects a hospital without any required specialty', () => {
    const result = check(cardiacHospital({ specialties: ['ORTHOPEDICS'] }));
    expect(result).toMatchObject({ eligible: false, codes: ['MISSING_SPECIALTY'] });
    expect(result.reasons[0]).toBe('Needs one of: CARDIOLOGY');
  });

  it('rejects a hospital missing a required facility', () => {
    const result = check(cardiacHospital({ facilities: ['CATH_LAB'] }));
    expect(result).toMatchObject({ eligible: false, codes: ['MISSING_FACILITY'] });
    expect(result.reasons[0]).toBe('Missing ICU');
  });

  it('rejects a hospital without enough free beds of the category bed type', () => {
    const result = check(cardiacHospital({ beds: beds({ icu: { total: 4, available: 0 } }) }));
    expect(result).toMatchObject({ eligible: false, codes: ['NO_BEDS'] });
    expect(result.reasons[0]).toBe('Only 0 ICU beds free (needs 1)');
  });

  it('passes with beds exactly equal to patientCount and fails with one less', () => {
    const hospital = cardiacHospital({ beds: beds({ icu: { total: 4, available: 2 } }) });
    expect(check(hospital, { patientCount: 2 }).eligible).toBe(true);
    const result = check(hospital, { patientCount: 3 });
    expect(result.codes).toEqual(['NO_BEDS']);
    expect(result.reasons[0]).toBe('Only 2 ICU beds free (needs 3)');
  });

  it('rejects an excluded hospital (string or ObjectId id)', () => {
    const hospital = cardiacHospital();
    for (const id of [String(hospital._id), hospital._id]) {
      const result = check(hospital, { excludeHospitalIds: [id] });
      expect(result).toEqual({ eligible: false, reasons: ['Already declined this emergency'], codes: ['EXCLUDED'] });
    }
    expect(check(hospital, { excludeHospitalIds: [new mongoose.Types.ObjectId()] }).eligible).toBe(true);
  });

  it('treats the specialty list as "any of" (BREATHING: PULMONOLOGY or GENERAL_EMERGENCY)', () => {
    const base = { facilities: ['VENTILATOR'], beds: beds() };
    const breathing = (specialties) => checkHospitalEligibility(cardiacHospital({ ...base, specialties }), { category: 'BREATHING' });
    expect(breathing(['PULMONOLOGY']).eligible).toBe(true);
    expect(breathing(['GENERAL_EMERGENCY']).eligible).toBe(true);
    expect(breathing(['CARDIOLOGY']).codes).toEqual(['MISSING_SPECIALTY']);
  });

  it('checks nicu beds for NEWBORN', () => {
    const newborn = (nicu) =>
      checkHospitalEligibility(cardiacHospital({ specialties: ['PEDIATRICS'], facilities: ['NICU'], beds: beds({ nicu }) }), {
        category: 'NEWBORN',
      });
    expect(newborn({ total: 2, available: 1 }).eligible).toBe(true);
    const full = newborn({ total: 2, available: 0 });
    expect(full.codes).toEqual(['NO_BEDS']);
    expect(full.reasons[0]).toContain('NICU');
  });

  it('reports every failing filter', () => {
    const result = check(
      cardiacHospital({ acceptingEmergencies: false, specialties: [], facilities: [], beds: beds({ icu: { total: 0, available: 0 } }) }),
    );
    expect(result.codes).toEqual(['NOT_ACCEPTING', 'MISSING_SPECIALTY', 'MISSING_FACILITY', 'NO_BEDS']);
  });

  it('throws 400 INVALID_CATEGORY for an unknown category', () => {
    let error;
    try {
      checkHospitalEligibility(cardiacHospital(), { category: 'HEADACHE' });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ statusCode: 400, code: 'INVALID_CATEGORY' });
  });
});
