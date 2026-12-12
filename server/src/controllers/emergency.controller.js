import { createEmergency, getAmbulanceOptions, toPatientView } from '../services/lifecycle/emergencyService.js';
import { sendSuccess } from '../utils/respond.js';

// POST /api/emergencies
// req.body was checked and normalised by validate({ body: emergencyCreateSchema }) (CZ-3): only the allowed
// fields remain (status, ambulance etc. are stripped), the phone is in +91 form and the pickup is inside Jaipur.
export async function create(req, res) {
  const { emergency, trackingToken } = await createEmergency(req.body);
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
