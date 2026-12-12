// Emergency status values. The ALLOWED TRANSITIONS between them are owned by CZ-4
// (server/src/services/timeline/transitions.js) - do not duplicate that table here.

export const EMERGENCY_STATUS = Object.freeze({
  SEARCHING: 'SEARCHING',
  AMBULANCE_REQUESTED: 'AMBULANCE_REQUESTED',
  NO_AMBULANCE_AVAILABLE: 'NO_AMBULANCE_AVAILABLE',
  ACCEPTED: 'ACCEPTED',
  EN_ROUTE_TO_PICKUP: 'EN_ROUTE_TO_PICKUP',
  AT_PICKUP: 'AT_PICKUP',
  PATIENT_ONBOARD: 'PATIENT_ONBOARD',
  EN_ROUTE_TO_HOSPITAL: 'EN_ROUTE_TO_HOSPITAL',
  AT_HOSPITAL: 'AT_HOSPITAL',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
});

export const EMERGENCY_STATUS_VALUES = Object.freeze(Object.values(EMERGENCY_STATUS));

export const EMERGENCY_STATUS_LABELS = Object.freeze({
  SEARCHING: 'Searching for an ambulance',
  AMBULANCE_REQUESTED: 'Waiting for the driver to respond',
  NO_AMBULANCE_AVAILABLE: 'No ambulance currently available',
  ACCEPTED: 'Ambulance assigned',
  EN_ROUTE_TO_PICKUP: 'Ambulance on the way to you',
  AT_PICKUP: 'Ambulance has arrived',
  PATIENT_ONBOARD: 'Patient picked up',
  EN_ROUTE_TO_HOSPITAL: 'On the way to hospital',
  AT_HOSPITAL: 'Arrived at hospital',
  COMPLETED: 'Handed over to hospital',
  CANCELLED: 'Cancelled',
});

export const TERMINAL_STATUSES = Object.freeze([EMERGENCY_STATUS.COMPLETED, EMERGENCY_STATUS.CANCELLED]);
