// Importing this file registers every Claude-owned model with Mongoose.
// CZ-4 adds models/EmergencyEvent.js separately (it is not re-exported here by CodeZero).
export { User } from './User.js';
export { Ambulance } from './Ambulance.js';
export { Hospital } from './Hospital.js';
export { Emergency } from './Emergency.js';
