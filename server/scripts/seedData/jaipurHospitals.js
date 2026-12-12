// SEVEN FICTIONAL hospitals in Jaipur, Rajasthan, for demonstration only.
// Names end in "(Demo)"; coordinates are approximate locality positions; phone numbers are fake.
// Varied on purpose so that matching rules can be demonstrated:
//   H2 has ICU 0 available        -> excluded for ICU categories (CARDIAC, BREATHING)
//   H4 has emergency beds 0       -> excluded for STROKE even though it has Neurology + CT
//   H6 has no emergency specialty -> never eligible
//   H7 is not accepting emergencies -> always excluded
//   OTHER category has 4 eligible hospitals -> driver sees only the top 3

import { FACILITIES as F, SPECIALTIES as S } from '../../src/config/constants.js';

export const JAIPUR_HOSPITALS = [
  {
    key: 'H1',
    name: 'Hawa Heart Institute (Demo)',
    address: 'Malviya Nagar, Jaipur, Rajasthan',
    phone: '+919000000101',
    at: { lat: 26.8565, lng: 75.821 },
    acceptingEmergencies: true,
    specialties: [S.CARDIOLOGY, S.GENERAL_EMERGENCY],
    facilities: [F.ICU, F.CATH_LAB, F.CT_SCAN],
    beds: {
      emergency: { total: 12, available: 5 },
      general: { total: 30, available: 8 },
      icu: { total: 10, available: 2 },
      nicu: { total: 0, available: 0 },
    },
    staff: { name: 'Ritu Sharma', email: 'staff.hawaheart@jeevanpath.test', phone: '+919000000201' },
  },
  {
    key: 'H2',
    name: 'Pink City Trauma Centre (Demo)',
    address: 'C-Scheme, Jaipur, Rajasthan',
    phone: '+919000000102',
    at: { lat: 26.902, lng: 75.806 },
    acceptingEmergencies: true,
    specialties: [S.TRAUMA_SURGERY, S.ORTHOPEDICS, S.NEUROLOGY, S.CARDIOLOGY, S.GENERAL_EMERGENCY],
    facilities: [F.CT_SCAN, F.MRI, F.ICU, F.BLOOD_BANK, F.VENTILATOR],
    beds: {
      emergency: { total: 15, available: 4 },
      general: { total: 40, available: 10 },
      icu: { total: 8, available: 0 },
      nicu: { total: 0, available: 0 },
    },
    staff: { name: 'Arjun Mehta', email: 'staff.pinkcitytrauma@jeevanpath.test', phone: '+919000000202' },
  },
  {
    key: 'H3',
    name: 'Vaishali Mother & Child Hospital (Demo)',
    address: 'Vaishali Nagar, Jaipur, Rajasthan',
    phone: '+919000000103',
    at: { lat: 26.905, lng: 75.748 },
    acceptingEmergencies: true,
    specialties: [S.OBSTETRICS_GYNECOLOGY, S.PEDIATRICS, S.GENERAL_EMERGENCY],
    facilities: [F.NICU, F.BLOOD_BANK],
    beds: {
      emergency: { total: 5, available: 2 },
      general: { total: 20, available: 6 },
      icu: { total: 0, available: 0 },
      nicu: { total: 6, available: 2 },
    },
    staff: { name: 'Kavita Joshi', email: 'staff.vaishalimc@jeevanpath.test', phone: '+919000000203' },
  },
  {
    key: 'H4',
    name: 'Mansarovar Neuro & Pulmonary Centre (Demo)',
    address: 'Mansarovar, Jaipur, Rajasthan',
    phone: '+919000000104',
    at: { lat: 26.854, lng: 75.765 },
    acceptingEmergencies: true,
    specialties: [S.NEUROLOGY, S.PULMONOLOGY, S.GENERAL_EMERGENCY],
    facilities: [F.CT_SCAN, F.MRI, F.ICU, F.VENTILATOR],
    beds: {
      emergency: { total: 10, available: 0 },
      general: { total: 25, available: 7 },
      icu: { total: 8, available: 3 },
      nicu: { total: 0, available: 0 },
    },
    staff: { name: 'Sameer Khan', email: 'staff.mansarovarneuro@jeevanpath.test', phone: '+919000000204' },
  },
  {
    key: 'H5',
    name: 'Jagatpura Burns & Surgical Hospital (Demo)',
    address: 'Jagatpura, Jaipur, Rajasthan',
    phone: '+919000000105',
    at: { lat: 26.824, lng: 75.86 },
    acceptingEmergencies: true,
    specialties: [S.BURNS_PLASTIC_SURGERY, S.TRAUMA_SURGERY, S.GENERAL_EMERGENCY],
    facilities: [F.BURN_UNIT, F.ICU, F.CT_SCAN],
    beds: {
      emergency: { total: 8, available: 3 },
      general: { total: 20, available: 5 },
      icu: { total: 4, available: 1 },
      nicu: { total: 0, available: 0 },
    },
    staff: { name: 'Neha Agarwal', email: 'staff.jagatpuraburns@jeevanpath.test', phone: '+919000000205' },
  },
  {
    key: 'H6',
    name: 'Vidhyadhar Kidney & Cancer Centre (Demo)',
    address: 'Vidhyadhar Nagar, Jaipur, Rajasthan',
    phone: '+919000000106',
    at: { lat: 26.962, lng: 75.785 },
    acceptingEmergencies: true,
    specialties: [S.NEPHROLOGY, S.ONCOLOGY],
    facilities: [F.DIALYSIS],
    beds: {
      emergency: { total: 0, available: 0 },
      general: { total: 30, available: 12 },
      icu: { total: 0, available: 0 },
      nicu: { total: 0, available: 0 },
    },
    staff: { name: 'Vikram Rathore', email: 'staff.vidhyadharkc@jeevanpath.test', phone: '+919000000206' },
  },
  {
    key: 'H7',
    name: 'Raja Park General Hospital (Demo)',
    address: 'Raja Park, Jaipur, Rajasthan',
    phone: '+919000000107',
    at: { lat: 26.893, lng: 75.833 },
    acceptingEmergencies: false,
    specialties: [S.CARDIOLOGY, S.PEDIATRICS, S.PULMONOLOGY, S.GENERAL_EMERGENCY],
    facilities: [F.ICU, F.CT_SCAN, F.VENTILATOR],
    beds: {
      emergency: { total: 10, available: 6 },
      general: { total: 30, available: 9 },
      icu: { total: 6, available: 4 },
      nicu: { total: 0, available: 0 },
    },
    staff: { name: 'Pooja Saini', email: 'staff.rajaparkgeneral@jeevanpath.test', phone: '+919000000207' },
  },
];
