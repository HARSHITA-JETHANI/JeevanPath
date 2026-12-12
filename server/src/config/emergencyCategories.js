// Illustrative, configurable matching rules per emergency category.
// IMPORTANT: the category is self-reported by the patient. It is NOT a diagnosis, and these rules are a
// demonstration of deterministic matching, not clinical guidance. Edit this table to change behaviour.
//
// ambulance.minLevel           - lowest acceptable vehicle level (see VEHICLE_LEVELS order)
// ambulance.requiredEquipment  - ALL must be on board (hard filter)
// hospital.requiredSpecialtiesAnyOf - hospital must have AT LEAST ONE of these (hard filter)
// hospital.requiredFacilities  - hospital must have ALL of these (hard filter)
// hospital.preferredSpecialties / preferredFacilities - only used to order eligible hospitals
// hospital.bedType             - bed category that must have available > 0 (hard filter) and is reserved

import { BED_TYPES, EQUIPMENT as E, FACILITIES as F, SPECIALTIES as S } from './constants.js';

const CATEGORIES = {
  CARDIAC: {
    label: 'Heart problem / chest pain',
    description: 'Chest pain, suspected heart attack, collapse with heart symptoms.',
    ambulance: { minLevel: 'ALS', requiredEquipment: [E.DEFIBRILLATOR, E.CARDIAC_MONITOR] },
    hospital: {
      requiredSpecialtiesAnyOf: [S.CARDIOLOGY],
      requiredFacilities: [F.ICU],
      preferredSpecialties: [],
      preferredFacilities: [F.CATH_LAB],
      bedType: BED_TYPES.ICU,
    },
  },
  STROKE: {
    label: 'Stroke / sudden weakness or confusion',
    description: 'Face drooping, arm weakness, slurred speech, sudden confusion.',
    ambulance: { minLevel: 'ALS', requiredEquipment: [E.OXYGEN] },
    hospital: {
      requiredSpecialtiesAnyOf: [S.NEUROLOGY],
      requiredFacilities: [F.CT_SCAN],
      preferredSpecialties: [],
      preferredFacilities: [F.ICU, F.MRI],
      bedType: BED_TYPES.EMERGENCY,
    },
  },
  TRAUMA: {
    label: 'Accident / serious injury',
    description: 'Road accident, fall, fracture, heavy bleeding.',
    ambulance: { minLevel: 'ALS', requiredEquipment: [E.SPINE_BOARD, E.OXYGEN] },
    hospital: {
      requiredSpecialtiesAnyOf: [S.TRAUMA_SURGERY],
      requiredFacilities: [F.CT_SCAN],
      preferredSpecialties: [S.ORTHOPEDICS],
      preferredFacilities: [F.BLOOD_BANK],
      bedType: BED_TYPES.EMERGENCY,
    },
  },
  BREATHING: {
    label: 'Breathing difficulty',
    description: 'Severe shortness of breath, choking, asthma attack.',
    ambulance: { minLevel: 'ALS', requiredEquipment: [E.OXYGEN] },
    hospital: {
      requiredSpecialtiesAnyOf: [S.PULMONOLOGY, S.GENERAL_EMERGENCY],
      requiredFacilities: [F.VENTILATOR],
      preferredSpecialties: [S.PULMONOLOGY],
      preferredFacilities: [F.ICU],
      bedType: BED_TYPES.ICU,
    },
  },
  PREGNANCY: {
    label: 'Pregnancy / labour',
    description: 'Labour pains, pregnancy complications.',
    ambulance: { minLevel: 'BLS', requiredEquipment: [E.OXYGEN] },
    hospital: {
      requiredSpecialtiesAnyOf: [S.OBSTETRICS_GYNECOLOGY],
      requiredFacilities: [],
      preferredSpecialties: [],
      preferredFacilities: [F.NICU, F.BLOOD_BANK],
      bedType: BED_TYPES.GENERAL,
    },
  },
  CHILD: {
    label: 'Child emergency',
    description: 'Emergency involving a child (high fever, seizure, injury).',
    ambulance: { minLevel: 'BLS', requiredEquipment: [E.OXYGEN] },
    hospital: {
      requiredSpecialtiesAnyOf: [S.PEDIATRICS],
      requiredFacilities: [],
      preferredSpecialties: [],
      preferredFacilities: [F.ICU],
      bedType: BED_TYPES.EMERGENCY,
    },
  },
  NEWBORN: {
    label: 'Newborn baby emergency',
    description: 'Emergency involving a newborn baby.',
    ambulance: { minLevel: 'MICU', requiredEquipment: [E.NEONATAL_INCUBATOR] },
    hospital: {
      requiredSpecialtiesAnyOf: [S.PEDIATRICS],
      requiredFacilities: [F.NICU],
      preferredSpecialties: [],
      preferredFacilities: [],
      bedType: BED_TYPES.NICU,
    },
  },
  BURNS: {
    label: 'Burns',
    description: 'Fire, chemical or electrical burns.',
    ambulance: { minLevel: 'ALS', requiredEquipment: [E.OXYGEN] },
    hospital: {
      requiredSpecialtiesAnyOf: [S.BURNS_PLASTIC_SURGERY],
      requiredFacilities: [F.BURN_UNIT],
      preferredSpecialties: [],
      preferredFacilities: [F.ICU],
      bedType: BED_TYPES.EMERGENCY,
    },
  },
  OTHER: {
    label: 'Other emergency',
    description: 'Any other urgent medical situation.',
    ambulance: { minLevel: 'BLS', requiredEquipment: [] },
    hospital: {
      requiredSpecialtiesAnyOf: [S.GENERAL_EMERGENCY],
      requiredFacilities: [],
      preferredSpecialties: [],
      preferredFacilities: [],
      bedType: BED_TYPES.EMERGENCY,
    },
  },
};

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

export const EMERGENCY_CATEGORIES = deepFreeze(CATEGORIES);

export const CATEGORY_KEYS = Object.freeze(Object.keys(EMERGENCY_CATEGORIES));

export function isValidCategory(key) {
  return typeof key === 'string' && Object.hasOwn(EMERGENCY_CATEGORIES, key);
}

/** Returns { key, label, description, ambulance, hospital } or null for an unknown key. */
export function getCategoryRequirements(key) {
  if (!isValidCategory(key)) return null;
  return { key, ...EMERGENCY_CATEGORIES[key] };
}

/** Public list for the patient form (no internal rules needed by the browser). */
export function listCategoriesForClient() {
  return CATEGORY_KEYS.map((key) => ({
    key,
    label: EMERGENCY_CATEGORIES[key].label,
    description: EMERGENCY_CATEGORIES[key].description,
  }));
}
