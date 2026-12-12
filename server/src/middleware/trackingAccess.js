import { ACTOR_TYPES } from '../config/constants.js';
import { Emergency } from '../models/index.js';
import { verifyTrackingToken } from '../services/lifecycle/trackingToken.js';
import { ApiError } from '../utils/ApiError.js';
import { PUBLIC_ID_PATTERN } from '../utils/publicId.js';

export const TRACKING_TOKEN_HEADER = 'X-Tracking-Token';

/**
 * Patient access to /api/emergencies/:publicId/... routes.
 * Requires the secret tracking token in the X-Tracking-Token header. On success sets:
 *   req.emergency - the Emergency document
 *   req.actor     - { type: 'PATIENT', displayName }
 * A wrong token and an unknown publicId give the same 404, so the endpoint cannot be used to probe IDs.
 */
export async function requireTrackingAccess(req, _res, next) {
  const { publicId } = req.params;
  const token = req.get(TRACKING_TOKEN_HEADER);
  const notFound = new ApiError(404, 'NOT_FOUND', 'Emergency not found or tracking token is invalid');

  if (typeof publicId !== 'string' || !PUBLIC_ID_PATTERN.test(publicId) || !token) throw notFound;

  const emergency = await Emergency.findOne({ publicId }).select('+trackingTokenHash');
  if (!emergency || !verifyTrackingToken(token, emergency.trackingTokenHash)) throw notFound;

  req.emergency = emergency;
  req.actor = { type: ACTOR_TYPES.PATIENT, userId: null, displayName: emergency.patientName };
  next();
}
