// Pure hospital eligibility check (CZ-2). No database access.
// Hard filters come from the category's `hospital` block in config/emergencyCategories.js.

import { getCategoryRequirements } from '../../config/emergencyCategories.js';
import { ApiError } from '../../utils/ApiError.js';

export const HOSPITAL_INELIGIBILITY = Object.freeze({
  NOT_ACCEPTING: 'NOT_ACCEPTING',
  MISSING_SPECIALTY: 'MISSING_SPECIALTY',
  MISSING_FACILITY: 'MISSING_FACILITY',
  NO_BEDS: 'NO_BEDS',
  EXCLUDED: 'EXCLUDED',
});

const C = HOSPITAL_INELIGIBILITY;

/** "icu" -> "ICU", "nicu" -> "NICU", "emergency" / "general" unchanged. */
export function bedTypeLabel(bedType) {
  return bedType === 'icu' || bedType === 'nicu' ? bedType.toUpperCase() : bedType;
}

/** Returns the category requirements or throws 400 INVALID_CATEGORY. */
export function requireCategory(category) {
  const requirements = getCategoryRequirements(category);
  if (!requirements) {
    throw new ApiError(400, 'INVALID_CATEGORY', `Unknown emergency category: ${String(category)}`, [
      { field: 'category', message: 'category must be a known emergency category key' },
    ]);
  }
  return requirements;
}

export const toPlain = (hospital) => (typeof hospital?.toObject === 'function' ? hospital.toObject() : (hospital ?? {}));

/** What the hospital offers from the category's lists (required and preferred). */
export function matchedCapabilities(hospital, hospitalRequirements) {
  const specialties = new Set(Array.isArray(hospital.specialties) ? hospital.specialties : []);
  const facilities = new Set(Array.isArray(hospital.facilities) ? hospital.facilities : []);
  const { requiredSpecialtiesAnyOf = [], requiredFacilities = [], preferredSpecialties = [], preferredFacilities = [] } =
    hospitalRequirements;
  const unique = (list) => [...new Set(list)];
  return {
    matchedSpecialties: unique([...requiredSpecialtiesAnyOf, ...preferredSpecialties]).filter((s) => specialties.has(s)),
    matchedFacilities: unique([...requiredFacilities, ...preferredFacilities]).filter((f) => facilities.has(f)),
    preferredMatches:
      preferredSpecialties.filter((s) => specialties.has(s)).length + preferredFacilities.filter((f) => facilities.has(f)).length,
  };
}

export function bedsAvailable(hospital, bedType) {
  const available = hospital.beds?.[bedType]?.available;
  return Number.isFinite(available) ? available : 0;
}

/**
 * checkHospitalEligibility(hospital, { category, patientCount, excludeHospitalIds })
 *   -> { eligible, reasons (readable, why NOT eligible), codes (HOSPITAL_INELIGIBILITY values) }
 * Accepts Mongoose documents and plain objects. Unknown category -> ApiError 400 INVALID_CATEGORY.
 */
export function checkHospitalEligibility(hospital, { category, patientCount = 1, excludeHospitalIds = [] } = {}) {
  const { hospital: rules } = requireCategory(category);
  const h = toPlain(hospital);
  const reasons = [];
  const codes = [];
  const fail = (code, reason) => {
    codes.push(code);
    reasons.push(reason);
  };

  if (h.acceptingEmergencies !== true) fail(C.NOT_ACCEPTING, 'Not accepting emergencies right now');

  const specialties = new Set(Array.isArray(h.specialties) ? h.specialties : []);
  const anyOf = rules.requiredSpecialtiesAnyOf ?? [];
  if (anyOf.length && !anyOf.some((s) => specialties.has(s))) {
    fail(C.MISSING_SPECIALTY, `Needs one of: ${anyOf.join(', ')}`);
  }

  const facilities = new Set(Array.isArray(h.facilities) ? h.facilities : []);
  const missingFacilities = (rules.requiredFacilities ?? []).filter((f) => !facilities.has(f));
  if (missingFacilities.length) fail(C.MISSING_FACILITY, `Missing ${missingFacilities.join(', ')}`);

  const free = bedsAvailable(h, rules.bedType);
  if (free < patientCount) {
    fail(C.NO_BEDS, `Only ${free} ${bedTypeLabel(rules.bedType)} bed${free === 1 ? '' : 's'} free (needs ${patientCount})`);
  }

  const excluded = new Set((excludeHospitalIds ?? []).map(String));
  if (h._id != null && excluded.has(String(h._id))) fail(C.EXCLUDED, 'Already declined this emergency');

  return { eligible: codes.length === 0, reasons, codes };
}

export default checkHospitalEligibility;
