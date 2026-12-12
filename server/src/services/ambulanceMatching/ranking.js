// Pure, deterministic ranking of ambulance candidates.
// Order: etaSeconds asc, roadDistanceMeters asc, straightLineDistanceMeters asc, registrationNumber asc.

const byNumber = (a, b) => {
  const x = Number.isFinite(a) ? a : Number.POSITIVE_INFINITY;
  const y = Number.isFinite(b) ? b : Number.POSITIVE_INFINITY;
  return x === y ? 0 : x < y ? -1 : 1;
};

const byString = (a, b) => {
  const x = String(a ?? '');
  const y = String(b ?? '');
  return x === y ? 0 : x < y ? -1 : 1;
};

function compareCandidates(a, b) {
  return (
    byNumber(a.etaSeconds, b.etaSeconds) ||
    byNumber(a.roadDistanceMeters, b.roadDistanceMeters) ||
    byNumber(a.straightLineDistanceMeters, b.straightLineDistanceMeters) ||
    byString(a.registrationNumber, b.registrationNumber)
  );
}

/** Returns a NEW array of NEW candidate objects, sorted, each with a 1-based `rank`. Input is not mutated. */
export function rankAmbulanceCandidates(candidates = []) {
  return [...candidates].sort(compareCandidates).map((candidate, index) => ({ ...candidate, rank: index + 1 }));
}

export default rankAmbulanceCandidates;
