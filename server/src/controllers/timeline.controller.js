import { EMERGENCY_STATUS_LABELS } from '../config/emergencyStatus.js';
import { Emergency } from '../models/index.js';
import { getTimeline, TIMELINE_AUDIENCES } from '../services/timeline/index.js';
import { ApiError } from '../utils/ApiError.js';
import { sendSuccess } from '../utils/respond.js';

// Same answer for "does not exist" and "not yours", so the endpoints cannot be used to probe IDs.
const notFound = () => new ApiError(404, 'NOT_FOUND', 'Emergency not found');

async function respondWithTimeline(res, emergency, audience) {
  const timeline = await getTimeline(emergency._id, { audience });
  sendSuccess(res, {
    publicId: emergency.publicId,
    status: emergency.status,
    statusLabel: EMERGENCY_STATUS_LABELS[emergency.status] ?? emergency.status,
    timeline,
  });
}

// GET /emergencies/:publicId/timeline  (requireTrackingAccess sets req.emergency)
export async function patientTimeline(req, res) {
  await respondWithTimeline(res, req.emergency, TIMELINE_AUDIENCES.PATIENT);
}

// GET /driver/emergencies/:id/timeline - the assigned driver, or the driver currently being asked.
export async function driverTimeline(req, res) {
  const { id } = req.validated.params;
  const me = req.user._id;
  const emergency = await Emergency.findOne({ _id: id, $or: [{ driver: me }, { 'currentRequest.driver': me }] })
    .select('publicId status')
    .lean();
  if (!emergency) throw notFound();
  await respondWithTimeline(res, emergency, TIMELINE_AUDIENCES.DRIVER);
}

// GET /hospital/emergencies/:id/timeline - staff of the hospital the emergency is assigned to.
export async function hospitalTimeline(req, res) {
  const { id } = req.validated.params;
  const hospital = req.user.hospital;
  if (!hospital) throw notFound();
  const emergency = await Emergency.findOne({ _id: id, 'hospitalAssignment.hospital': hospital }).select('publicId status').lean();
  if (!emergency) throw notFound();
  await respondWithTimeline(res, emergency, TIMELINE_AUDIENCES.HOSPITAL_STAFF);
}
