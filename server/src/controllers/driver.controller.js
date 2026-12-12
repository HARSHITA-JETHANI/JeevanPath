import {
  acceptRequest,
  declineRequest,
  setAvailability,
  updateMissionStatus,
} from '../services/lifecycle/dispatchService.js';
import { getDriverDashboard } from '../services/lifecycle/driverService.js';
import { updateDriverLocation } from '../services/lifecycle/locationService.js';
import { getHospitalOptions, selectHospital, withdrawHospital } from '../services/lifecycle/hospitalService.js';
import { sendSuccess } from '../utils/respond.js';

// Every handler answers with the fresh dashboard, so the driver's screen always shows the real state.
const dashboard = async (req, res) => sendSuccess(res, await getDriverDashboard(req.user));

// GET /api/driver/dashboard
export const getDashboard = dashboard;

// PATCH /api/driver/availability  { available: boolean }
export async function availability(req, res) {
  await setAvailability(req.user, req.body.available);
  await dashboard(req, res);
}

// POST /api/driver/emergencies/:id/accept
export async function accept(req, res) {
  await acceptRequest(req.validated.params.id, req.user);
  await dashboard(req, res);
}

// POST /api/driver/emergencies/:id/decline
export async function decline(req, res) {
  await declineRequest(req.validated.params.id, req.user);
  await dashboard(req, res);
}

// POST /api/driver/emergencies/:id/status  { status }
export async function progress(req, res) {
  await updateMissionStatus(req.validated.params.id, req.user, req.body.status);
  await dashboard(req, res);
}

// GET /api/driver/emergencies/:id/hospital-options -> { hospitals, meta } (top suitable hospitals, ranked live)
export async function hospitalOptions(req, res) {
  sendSuccess(res, await getHospitalOptions(req.validated.params.id, req.user));
}

// POST /api/driver/emergencies/:id/hospital  { hospitalId }
export async function chooseHospital(req, res) {
  await selectHospital(req.validated.params.id, req.user, req.body.hospitalId);
  await dashboard(req, res);
}

// POST /api/driver/emergencies/:id/hospital/withdraw
export async function withdrawHospitalChoice(req, res) {
  await withdrawHospital(req.validated.params.id, req.user);
  await dashboard(req, res);
}
// POST /api/driver/location  { lat, lng, source: GPS|SIMULATED, accuracyMeters? } -> { accepted, location, eta }
export async function location(req, res) {
  sendSuccess(res, await updateDriverLocation(req.user, req.body));
}