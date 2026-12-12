import { describe, expect, it } from 'vitest';
import { rankHospitals } from '../../../src/services/hospitalMatching/ranking.js';

let seq = 0;
// CARDIAC: preferredSpecialties [], preferredFacilities [CATH_LAB] -> tier 1 with a cath lab, 0 without.
function hospital(name, { cathLab = false, icuFree = 2 } = {}) {
  seq += 1;
  return {
    _id: `65f0000000000000000000${String(seq).padStart(2, '0')}`,
    name,
    specialties: ['CARDIOLOGY'],
    facilities: cathLab ? ['ICU', 'CATH_LAB'] : ['ICU'],
    beds: { icu: { total: 4, available: icuFree } },
  };
}

const candidate = (h, etaSeconds, distanceMeters, routingMethod = 'OSRM') => ({ hospital: h, etaSeconds, distanceMeters, routingMethod });
const names = (ranked) => ranked.map((r) => r.hospital.name);
const rank = (candidates) => rankHospitals(candidates, { category: 'CARDIAC' });

describe('rankHospitals', () => {
  it('ranks a higher compatibility tier above a faster ETA', () => {
    const ranked = rank([candidate(hospital('Fast General'), 300, 3000), candidate(hospital('Slow Cath Lab', { cathLab: true }), 900, 9000)]);
    expect(names(ranked)).toEqual(['Slow Cath Lab', 'Fast General']);
    expect(ranked.map((r) => r.tier)).toEqual([1, 0]);
  });

  it('within a tier, puts the faster ETA first', () => {
    const ranked = rank([candidate(hospital('B'), 700, 5000), candidate(hospital('A'), 400, 8000)]);
    expect(names(ranked)).toEqual(['A', 'B']);
  });

  it('with the same ETA, puts the shorter distance first', () => {
    const ranked = rank([candidate(hospital('A'), 600, 7000), candidate(hospital('B'), 600, 6000)]);
    expect(names(ranked)).toEqual(['B', 'A']);
  });

  it('on a full tie, orders by name', () => {
    const ranked = rank([
      candidate(hospital('Mahatma Gandhi Hospital (Demo)'), 600, 6000),
      candidate(hospital('Fortis Escorts (Demo)'), 600, 6000),
      candidate(hospital('SMS Hospital (Demo)'), 600, 6000),
    ]);
    expect(names(ranked)).toEqual(['Fortis Escorts (Demo)', 'Mahatma Gandhi Hospital (Demo)', 'SMS Hospital (Demo)']);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3]);
  });

  it('adds readable reasons and matched lists', () => {
    const [top] = rank([candidate(hospital('Heart Centre', { cathLab: true, icuFree: 3 }), 512, 7000)]);
    expect(top.matchedSpecialties).toEqual(['CARDIOLOGY']);
    expect(top.matchedFacilities).toEqual(['ICU', 'CATH_LAB']);
    expect(top.reasons).toEqual(['Has CARDIOLOGY', 'Has ICU', 'Has CATH_LAB', '3 ICU beds free', 'About 9 min by road']);
  });

  it('says "estimated" only for the straight-line method', () => {
    const [estimated] = rank([candidate(hospital('Est', { icuFree: 1 }), 540, 6000, 'STRAIGHT_LINE_ESTIMATE')]);
    expect(estimated.reasons).toContain('About 9 min by road (estimated)');
    expect(estimated.reasons).toContain('1 ICU bed free');
    const [osrm] = rank([candidate(hospital('Osrm'), 540, 6000, 'OSRM')]);
    expect(osrm.reasons.join(' ')).not.toContain('estimated');
  });

  it('does not mutate the input and returns ranks 1..n', () => {
    const input = [candidate(hospital('B'), 900, 1), candidate(hospital('A'), 300, 1)];
    const snapshot = structuredClone(input);
    const ranked = rank(input);
    expect(input).toEqual(snapshot);
    expect(ranked).not.toBe(input);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2]);
    expect(rank([])).toEqual([]);
  });

  it('rejects an unknown category', () => {
    expect(() => rankHospitals([], { category: 'NOPE' })).toThrow(expect.objectContaining({ code: 'INVALID_CATEGORY' }));
  });
});
