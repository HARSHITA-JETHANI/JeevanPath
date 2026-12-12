// FOURTEEN FICTIONAL ambulances in Jaipur, each with one fictional driver. Demonstration only.
// Mix: 5 BLS, 6 ALS, 3 MICU. Special cases for matching demos:
//   RJ14-JP-0009 and RJ14-JP-0010 have stale locations (2 hours old) -> always excluded
//   RJ14-JP-0011 is in MAINTENANCE, RJ14-JP-0012 is OFFLINE           -> excluded
//   RJ14-JP-0007 is the only MICU with a neonatal incubator            -> only option for NEWBORN

import { AMBULANCE_STATUS as A, EQUIPMENT as E } from '../../src/config/constants.js';

const ALS_KIT = [E.OXYGEN, E.DEFIBRILLATOR, E.CARDIAC_MONITOR, E.SUCTION, E.SPINE_BOARD];
const MICU_KIT = [...ALS_KIT, E.VENTILATOR];

export const STALE_MINUTES_AGO = 120;

export const JAIPUR_AMBULANCES = [
  {
    registrationNumber: 'RJ14-JP-0001', vehicleLevel: 'ALS', equipment: ALS_KIT, patientCapacity: 1,
    operatorName: 'Jaipur Lifeline Ambulance Service (Demo)', area: 'Malviya Nagar', at: { lat: 26.853, lng: 75.815 },
    status: A.AVAILABLE, driver: { name: 'Ramesh Yadav', email: 'driver01@jeevanpath.test', phone: '+919000000301' },
  },
  {
    registrationNumber: 'RJ14-JP-0002', vehicleLevel: 'BLS', equipment: [E.OXYGEN, E.SUCTION, E.WHEELCHAIR_LIFT], patientCapacity: 2,
    operatorName: 'Pink City Medics (Demo)', area: 'Vaishali Nagar', at: { lat: 26.911, lng: 75.743 },
    status: A.AVAILABLE, driver: { name: 'Suresh Kumawat', email: 'driver02@jeevanpath.test', phone: '+919000000302' },
  },
  {
    registrationNumber: 'RJ14-JP-0003', vehicleLevel: 'MICU', equipment: MICU_KIT, patientCapacity: 1,
    operatorName: 'Rajasthan Rapid Response (Demo)', area: 'Mansarovar', at: { lat: 26.867, lng: 75.759 },
    status: A.AVAILABLE, driver: { name: 'Imran Qureshi', email: 'driver03@jeevanpath.test', phone: '+919000000303' },
  },
  {
    registrationNumber: 'RJ14-JP-0004', vehicleLevel: 'ALS', equipment: ALS_KIT, patientCapacity: 1,
    operatorName: 'Jaipur Lifeline Ambulance Service (Demo)', area: 'C-Scheme', at: { lat: 26.906, lng: 75.801 },
    status: A.AVAILABLE, driver: { name: 'Mahendra Singh', email: 'driver04@jeevanpath.test', phone: '+919000000304' },
  },
  {
    registrationNumber: 'RJ14-JP-0005', vehicleLevel: 'BLS', equipment: [E.OXYGEN, E.SUCTION], patientCapacity: 2,
    operatorName: 'Pink City Medics (Demo)', area: 'Jagatpura', at: { lat: 26.829, lng: 75.85 },
    status: A.AVAILABLE, driver: { name: 'Deepak Meena', email: 'driver05@jeevanpath.test', phone: '+919000000305' },
  },
  {
    registrationNumber: 'RJ14-JP-0006', vehicleLevel: 'ALS', equipment: ALS_KIT, patientCapacity: 1,
    operatorName: 'Rajasthan Rapid Response (Demo)', area: 'Sitapura', at: { lat: 26.782, lng: 75.835 },
    status: A.AVAILABLE, driver: { name: 'Gopal Choudhary', email: 'driver06@jeevanpath.test', phone: '+919000000306' },
  },
  {
    registrationNumber: 'RJ14-JP-0007', vehicleLevel: 'MICU', equipment: [...MICU_KIT, E.NEONATAL_INCUBATOR], patientCapacity: 1,
    operatorName: 'Jaipur Lifeline Ambulance Service (Demo)', area: 'Vidhyadhar Nagar', at: { lat: 26.958, lng: 75.779 },
    status: A.AVAILABLE, driver: { name: 'Anil Sharma', email: 'driver07@jeevanpath.test', phone: '+919000000307' },
  },
  {
    registrationNumber: 'RJ14-JP-0008', vehicleLevel: 'BLS', equipment: [E.OXYGEN], patientCapacity: 2,
    operatorName: 'Pink City Medics (Demo)', area: 'Raja Park', at: { lat: 26.895, lng: 75.829 },
    status: A.AVAILABLE, driver: { name: 'Prakash Jangid', email: 'driver08@jeevanpath.test', phone: '+919000000308' },
  },
  {
    registrationNumber: 'RJ14-JP-0009', vehicleLevel: 'ALS', equipment: ALS_KIT, patientCapacity: 1,
    operatorName: 'Rajasthan Rapid Response (Demo)', area: 'Jhotwara', at: { lat: 26.953, lng: 75.742 },
    status: A.AVAILABLE, staleLocation: true, driver: { name: 'Lokesh Saini', email: 'driver09@jeevanpath.test', phone: '+919000000309' },
  },
  {
    registrationNumber: 'RJ14-JP-0010', vehicleLevel: 'BLS', equipment: [E.OXYGEN, E.SUCTION], patientCapacity: 2,
    operatorName: 'Pink City Medics (Demo)', area: 'Sanganer', at: { lat: 26.82, lng: 75.786 },
    status: A.AVAILABLE, staleLocation: true, driver: { name: 'Hemant Gurjar', email: 'driver10@jeevanpath.test', phone: '+919000000310' },
  },
  {
    registrationNumber: 'RJ14-JP-0011', vehicleLevel: 'ALS', equipment: ALS_KIT, patientCapacity: 1,
    operatorName: 'Jaipur Lifeline Ambulance Service (Demo)', area: 'Bani Park', at: { lat: 26.929, lng: 75.793 },
    status: A.MAINTENANCE, driver: { name: 'Naresh Bairwa', email: 'driver11@jeevanpath.test', phone: '+919000000311' },
  },
  {
    registrationNumber: 'RJ14-JP-0012', vehicleLevel: 'BLS', equipment: [E.OXYGEN, E.WHEELCHAIR_LIFT], patientCapacity: 2,
    operatorName: 'Rajasthan Rapid Response (Demo)', area: 'Durgapura', at: { lat: 26.852, lng: 75.793 },
    status: A.OFFLINE, driver: { name: 'Sunil Prajapat', email: 'driver12@jeevanpath.test', phone: '+919000000312' },
  },
  {
    registrationNumber: 'RJ14-JP-0013', vehicleLevel: 'ALS', equipment: ALS_KIT, patientCapacity: 2,
    operatorName: 'Pink City Medics (Demo)', area: 'Tonk Road', at: { lat: 26.872, lng: 75.8 },
    status: A.AVAILABLE, driver: { name: 'Rajendra Swami', email: 'driver13@jeevanpath.test', phone: '+919000000313' },
  },
  {
    registrationNumber: 'RJ14-JP-0014', vehicleLevel: 'MICU', equipment: MICU_KIT, patientCapacity: 1,
    operatorName: 'Rajasthan Rapid Response (Demo)', area: 'Gopalpura', at: { lat: 26.861, lng: 75.776 },
    status: A.AVAILABLE, driver: { name: 'Vijay Tanwar', email: 'driver14@jeevanpath.test', phone: '+919000000314' },
  },
];

// Ambulances whose location must stay stale (the demo heartbeat skips these).
export const DEMO_STALE_REGISTRATIONS = Object.freeze(
  JAIPUR_AMBULANCES.filter((a) => a.staleLocation).map((a) => a.registrationNumber),
);
