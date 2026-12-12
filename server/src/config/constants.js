// Shared enumerations. Values are stored in MongoDB exactly as written here.
// Object enums are used as `CONSTANT.KEY`; use Object.values(CONSTANT) for the list of allowed values.

export const ROLES = Object.freeze({
  DRIVER: 'DRIVER',
  HOSPITAL_STAFF: 'HOSPITAL_STAFF',
});

// Who performed an action (timeline entries, lifecycle services). Patients have no account.
export const ACTOR_TYPES = Object.freeze({
  PATIENT: 'PATIENT',
  DRIVER: 'DRIVER',
  HOSPITAL_STAFF: 'HOSPITAL_STAFF',
  SYSTEM: 'SYSTEM',
});

export const AMBULANCE_STATUS = Object.freeze({
  OFFLINE: 'OFFLINE',
  AVAILABLE: 'AVAILABLE',
  REQUESTED: 'REQUESTED', // reserved while its driver decides (max DRIVER_RESPONSE_SECONDS)
  ON_MISSION: 'ON_MISSION',
  MAINTENANCE: 'MAINTENANCE',
});

// Ordered from least to most capable. Index comparison decides "level >= required level".
export const VEHICLE_LEVELS = Object.freeze(['BLS', 'ALS', 'MICU']);

export const VEHICLE_LEVEL_LABELS = Object.freeze({
  BLS: 'Basic Life Support',
  ALS: 'Advanced Life Support',
  MICU: 'Mobile Intensive Care Unit',
});

export const EQUIPMENT = Object.freeze({
  OXYGEN: 'OXYGEN',
  DEFIBRILLATOR: 'DEFIBRILLATOR',
  CARDIAC_MONITOR: 'CARDIAC_MONITOR',
  VENTILATOR: 'VENTILATOR',
  SUCTION: 'SUCTION',
  SPINE_BOARD: 'SPINE_BOARD',
  NEONATAL_INCUBATOR: 'NEONATAL_INCUBATOR',
  WHEELCHAIR_LIFT: 'WHEELCHAIR_LIFT',
});

export const SPECIALTIES = Object.freeze({
  CARDIOLOGY: 'CARDIOLOGY',
  NEUROLOGY: 'NEUROLOGY',
  TRAUMA_SURGERY: 'TRAUMA_SURGERY',
  ORTHOPEDICS: 'ORTHOPEDICS',
  OBSTETRICS_GYNECOLOGY: 'OBSTETRICS_GYNECOLOGY',
  PEDIATRICS: 'PEDIATRICS',
  PULMONOLOGY: 'PULMONOLOGY',
  NEPHROLOGY: 'NEPHROLOGY',
  ONCOLOGY: 'ONCOLOGY',
  BURNS_PLASTIC_SURGERY: 'BURNS_PLASTIC_SURGERY',
  GENERAL_EMERGENCY: 'GENERAL_EMERGENCY',
});

export const FACILITIES = Object.freeze({
  ICU: 'ICU',
  NICU: 'NICU',
  VENTILATOR: 'VENTILATOR',
  CT_SCAN: 'CT_SCAN',
  CATH_LAB: 'CATH_LAB',
  MRI: 'MRI',
  BLOOD_BANK: 'BLOOD_BANK',
  DIALYSIS: 'DIALYSIS',
  BURN_UNIT: 'BURN_UNIT',
});

// Values are the keys of hospital.beds.
export const BED_TYPES = Object.freeze({
  EMERGENCY: 'emergency',
  GENERAL: 'general',
  ICU: 'icu',
  NICU: 'nicu',
});

export const LOCATION_SOURCE = Object.freeze({
  GPS: 'GPS',
  SIMULATED: 'SIMULATED',
  SEED: 'SEED',
});

export const PICKUP_SOURCE = Object.freeze({
  GPS: 'GPS',
  MANUAL: 'MANUAL',
});

export const HOSPITAL_ASSIGNMENT_STATUS = Object.freeze({
  AWAITING_ACK: 'AWAITING_ACK',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  REJECTED: 'REJECTED',
  WITHDRAWN: 'WITHDRAWN',
  RELEASED: 'RELEASED',
  COMPLETED: 'COMPLETED',
});

export const DISPATCH_OUTCOME = Object.freeze({
  ACCEPTED: 'ACCEPTED',
  DECLINED: 'DECLINED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
});

export const ETA_TARGET = Object.freeze({
  PICKUP: 'PICKUP',
  HOSPITAL: 'HOSPITAL',
});

export const ROUTING_METHOD = Object.freeze({
  OSRM: 'OSRM',
  STRAIGHT_LINE_ESTIMATE: 'STRAIGHT_LINE_ESTIMATE',
  MIXED: 'MIXED',
});

// Field limits shared by the Mongoose schemas and (later) the CZ-3 request validators.
export const LIMITS = Object.freeze({
  PATIENT_NAME_MIN: 2,
  PATIENT_NAME_MAX: 80,
  PATIENT_COUNT_MIN: 1,
  PATIENT_COUNT_MAX: 10,
  ADDITIONAL_INFO_MAX: 500,
  ADDRESS_MAX: 200,
  NOTE_MAX: 300,
});

// Indian mobile number stored in E.164 form, e.g. +919876543210.
export const PHONE_E164_INDIA = /^\+91[6-9]\d{9}$/;
