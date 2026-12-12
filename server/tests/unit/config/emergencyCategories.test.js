import { describe, expect, it } from 'vitest';
import { BED_TYPES, EQUIPMENT, FACILITIES, SPECIALTIES, VEHICLE_LEVELS } from '../../../src/config/constants.js';
import {
  CATEGORY_KEYS,
  getCategoryRequirements,
  isValidCategory,
  listCategoriesForClient,
} from '../../../src/config/emergencyCategories.js';

describe('emergency category rules', () => {
  it.each(CATEGORY_KEYS)('%s only references known levels, equipment, specialties, facilities and bed types', (key) => {
    const rules = getCategoryRequirements(key);
    expect(VEHICLE_LEVELS).toContain(rules.ambulance.minLevel);
    rules.ambulance.requiredEquipment.forEach((e) => expect(Object.values(EQUIPMENT)).toContain(e));
    expect(rules.hospital.requiredSpecialtiesAnyOf.length).toBeGreaterThan(0);
    [...rules.hospital.requiredSpecialtiesAnyOf, ...rules.hospital.preferredSpecialties].forEach((s) =>
      expect(Object.values(SPECIALTIES)).toContain(s),
    );
    [...rules.hospital.requiredFacilities, ...rules.hospital.preferredFacilities].forEach((f) =>
      expect(Object.values(FACILITIES)).toContain(f),
    );
    expect(Object.values(BED_TYPES)).toContain(rules.hospital.bedType);
  });

  it('returns null for unknown or non-string categories', () => {
    expect(getCategoryRequirements('ALIENS')).toBeNull();
    expect(getCategoryRequirements(undefined)).toBeNull();
    expect(getCategoryRequirements('toString')).toBeNull();
    expect(isValidCategory('constructor')).toBe(false);
  });

  it('rules cannot be modified at runtime', () => {
    const rules = getCategoryRequirements('CARDIAC');
    expect(() => rules.ambulance.requiredEquipment.push('VENTILATOR')).toThrow();
  });

  it('client list exposes only key, label and description', () => {
    const list = listCategoriesForClient();
    expect(list).toHaveLength(CATEGORY_KEYS.length);
    list.forEach((c) => expect(Object.keys(c).sort()).toEqual(['description', 'key', 'label']));
  });
});
