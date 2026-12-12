import { getHospitalDashboard } from '../services/lifecycle/hospitalDashboardService.js';
import {
  acknowledgeAssignment,
  completeHandover,
  rejectAssignment,
  updateCapacity,
} from '../services/lifecycle/hospitalService.js';
import { sendSuccess } from '../utils/respond.js';

// Every handler answers with the fresh dashboard, so the hospital's screen always shows the real state.
const dashboard = async (req, res) => sendSuccess(res, await getHospitalDashboard(req.user));

// GET /api/hospital/dashboard
export const getDashboard = dashboard;

// PATCH /api/hospital/capacity  { beds?, acceptingEmergencies? }
export async function capacity(req, res) {
  await updateCapacity(req.user, req.body);
  await dashboard(req, res);
}

// POST /api/hospital/emergencies/:id/acknowledge
export async function acknowledge(req, res) {
  await acknowledgeAssignment(req.validated.params.id, req.user);
  await dashboard(req, res);
}

// POST /api/hospital/emergencies/:id/reject  { reason? }
export async function reject(req, res) {
  await rejectAssignment(req.validated.params.id, req.user, req.body.reason);
  await dashboard(req, res);
}

// POST /api/hospital/emergencies/:id/complete
export async function complete(req, res) {
  await completeHandover(req.validated.params.id, req.user);
  await dashboard(req, res);
}
