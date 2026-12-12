import { createEmergency, getAmbulanceOptions, toPatientView } from '../services/lifecycle/emergencyService.js';
import { ApiError } from '../utils/ApiError.js';
import { sendSuccess } from '../utils/respond.js';

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Copies ONLY the fields a patient may set (status, ambulance, etc. can never be injected).
 * This is not validation: field rules (types, ranges, Jaipur service area) come from CZ-3's validate()
 * middleware, and the Mongoose schema rejects anything invalid until then.
 */
function pickCreateFields(body) {
  if (!isPlainObject(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object');
  }
  const pickup = isPlainObject(body.pickup) ? body.pickup : {};
  return {
    patientName: body.patientName,
    phone: body.phone,
    category: body.category,
    patientCount: body.patientCount,
    additionalInfo: body.additionalInfo,
    pickup: { lat: pickup.lat, lng: pickup.lng, address: pickup.address, source: pickup.source },
  };
}

// POST /api/emergencies
export async function create(req, res) {
  const { emergency, trackingToken } = await createEmergency(pickCreateFields(req.body));
  sendSuccess(
    res,
    {
      emergency: toPatientView(emergency),
      trackingToken,
      trackingPath: `/track/${emergency.publicId}#t=${trackingToken}`,
    },
    201,
  );
}

// GET /api/emergencies/:publicId  (requireTrackingAccess sets req.emergency)
export function getOne(req, res) {
  sendSuccess(res, { emergency: toPatientView(req.emergency) });
}

// GET /api/emergencies/:publicId/ambulance-options
export async function ambulanceOptions(req, res) {
  sendSuccess(res, await getAmbulanceOptions(req.emergency));
}
