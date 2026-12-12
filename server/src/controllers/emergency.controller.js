import { cancelEmergency, searchAgain, selectAmbulance } from '../services/lifecycle/dispatchService.js';
import { createEmergency, getAmbulanceOptions, getPatientView, toPatientView } from '../services/lifecycle/emergencyService.js';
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

// GET /api/emergencies/:publicId  (requireTrackingAccess sets req.emergency and req.actor)
export async function getOne(req, res) {
  sendSuccess(res, { emergency: await getPatientView(req.emergency._id) });
}

// GET /api/emergencies/:publicId/ambulance-options
export async function ambulanceOptions(req, res) {
  sendSuccess(res, await getAmbulanceOptions(req.emergency));
}

// POST /api/emergencies/:publicId/select-ambulance  { ambulanceId }
export async function select(req, res) {
  await selectAmbulance(req.emergency._id, req.body.ambulanceId, req.actor);
  sendSuccess(res, { emergency: await getPatientView(req.emergency._id) });
}

// POST /api/emergencies/:publicId/search-again
export async function retrySearch(req, res) {
  await searchAgain(req.emergency._id, req.actor);
  sendSuccess(res, { emergency: await getPatientView(req.emergency._id) });
}

// POST /api/emergencies/:publicId/cancel  { reason? }
export async function cancel(req, res) {
  await cancelEmergency(req.emergency._id, req.actor, req.body.reason);
  sendSuccess(res, { emergency: await getPatientView(req.emergency._id) });
}
