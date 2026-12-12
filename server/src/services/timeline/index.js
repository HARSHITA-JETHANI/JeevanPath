// Public API of the status machine and timeline module.

export { ALLOWED_TRANSITIONS, assertTransition, canTransition, getAllowedNextStatuses } from './transitions.js';
export {
  ALLOWED_UPDATE_OPERATORS,
  TIMELINE_AUDIENCES,
  getTimeline,
  recordEmergencyCreated,
  recordEmergencyEvent,
  transitionEmergency,
} from './timelineService.js';
export { EVENT_TYPES, EmergencyEvent } from '../../models/EmergencyEvent.js';
