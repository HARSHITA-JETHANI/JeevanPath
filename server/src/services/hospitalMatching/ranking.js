// Pure, deterministic hospital ranking (CZ-2). No weighted score.
// Order: compatibility tier desc, etaSeconds asc, distanceMeters asc, name asc, then id asc (full determinism).
// Tier = how many of the category's preferredSpecialties + preferredFacilities the hospital has.

import { ROUTING_METHOD } from '../../config/constants.js';
import { bedsAvailable, bedTypeLabel, matchedCapabilities, requireCategory, toPlain } from './eligibility.js';

const num = (value) => (Number.isFinite(value) ? value : Number.POSITIVE_INFINITY);
const cmp = (x, y) => (x === y ? 0 : x < y ? -1 : 1);

function compare(a, b) {
  return (
    cmp(b.tier, a.tier) ||
    cmp(num(a.etaSeconds), num(b.etaSeconds)) ||
    cmp(num(a.distanceMeters), num(b.distanceMeters)) ||
    cmp(String(a.hospitalData.name ?? ''), String(b.hospitalData.name ?? '')) ||
    cmp(String(a.hospitalData._id ?? ''), String(b.hospitalData._id ?? ''))
  );
}

function buildReasons({ matchedSpecialties, matchedFacilities }, free, bedType, etaSeconds, routingMethod) {
  const reasons = [...matchedSpecialties.map((s) => `Has ${s}`), ...matchedFacilities.map((f) => `Has ${f}`)];
  reasons.push(`${free} ${bedTypeLabel(bedType)} bed${free === 1 ? '' : 's'} free`);
  if (Number.isFinite(etaSeconds)) {
    const minutes = Math.ceil(etaSeconds / 60);
    const estimated = routingMethod === ROUTING_METHOD.STRAIGHT_LINE_ESTIMATE ? ' (estimated)' : '';
    reasons.push(`About ${minutes} min by road${estimated}`);
  }
  return reasons;
}

/**
 * rankHospitals(candidates, { category })
 *   candidates: [{ hospital, etaSeconds, distanceMeters, routingMethod }]
 *   -> NEW array of { ...candidate, rank, tier, matchedSpecialties, matchedFacilities, reasons }, best first.
 * The input array and its objects are not mutated. Unknown category -> ApiError 400 INVALID_CATEGORY.
 */
export function rankHospitals(candidates = [], { category } = {}) {
  const { hospital: rules } = requireCategory(category);

  return candidates
    .map((candidate) => {
      const hospitalData = toPlain(candidate.hospital);
      const matched = matchedCapabilities(hospitalData, rules);
      return { candidate, hospitalData, tier: matched.preferredMatches, matched, etaSeconds: candidate.etaSeconds, distanceMeters: candidate.distanceMeters };
    })
    .sort(compare)
    .map(({ candidate, hospitalData, tier, matched }, index) => ({
      ...candidate,
      rank: index + 1,
      tier,
      matchedSpecialties: matched.matchedSpecialties,
      matchedFacilities: matched.matchedFacilities,
      reasons: buildReasons(matched, bedsAvailable(hospitalData, rules.bedType), rules.bedType, candidate.etaSeconds, candidate.routingMethod),
    }));
}

export default rankHospitals;
