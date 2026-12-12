import { describe, expect, it } from 'vitest';
import { rankAmbulanceCandidates } from '../../../src/services/ambulanceMatching/ranking.js';

const candidate = (registrationNumber, etaSeconds, roadDistanceMeters, straightLineDistanceMeters) => ({
  registrationNumber,
  etaSeconds,
  roadDistanceMeters,
  straightLineDistanceMeters,
});

const order = (ranked) => ranked.map((c) => c.registrationNumber);

describe('rankAmbulanceCandidates', () => {
  it('ranks a lower ETA first even when its straight-line distance is larger', () => {
    const near = candidate('RJ14-TS-0001', 900, 4000, 2500); // close, but slow route
    const far = candidate('RJ14-TS-0002', 480, 6000, 5000);
    const ranked = rankAmbulanceCandidates([near, far]);
    expect(order(ranked)).toEqual(['RJ14-TS-0002', 'RJ14-TS-0001']);
    expect(ranked.map((c) => c.rank)).toEqual([1, 2]);
  });

  it('breaks an ETA tie by road distance', () => {
    const ranked = rankAmbulanceCandidates([candidate('RJ14-TS-0001', 600, 7000, 3000), candidate('RJ14-TS-0002', 600, 6500, 4000)]);
    expect(order(ranked)).toEqual(['RJ14-TS-0002', 'RJ14-TS-0001']);
  });

  it('then by straight-line distance', () => {
    const ranked = rankAmbulanceCandidates([candidate('RJ14-TS-0001', 600, 7000, 3500), candidate('RJ14-TS-0002', 600, 7000, 3000)]);
    expect(order(ranked)).toEqual(['RJ14-TS-0002', 'RJ14-TS-0001']);
  });

  it('then by registrationNumber', () => {
    const ranked = rankAmbulanceCandidates([
      candidate('RJ14-TS-0003', 600, 7000, 3000),
      candidate('RJ14-TS-0001', 600, 7000, 3000),
      candidate('RJ14-TS-0002', 600, 7000, 3000),
    ]);
    expect(order(ranked)).toEqual(['RJ14-TS-0001', 'RJ14-TS-0002', 'RJ14-TS-0003']);
    expect(ranked.map((c) => c.rank)).toEqual([1, 2, 3]);
  });

  it('does not mutate the input array or its objects', () => {
    const input = [candidate('RJ14-TS-0002', 900, 1, 1), candidate('RJ14-TS-0001', 300, 1, 1)];
    const snapshot = structuredClone(input);
    const ranked = rankAmbulanceCandidates(input);
    expect(input).toEqual(snapshot);
    expect(ranked).not.toBe(input);
    expect(input[0]).not.toHaveProperty('rank');
  });

  it('returns an empty array for no candidates', () => {
    expect(rankAmbulanceCandidates([])).toEqual([]);
  });
});
