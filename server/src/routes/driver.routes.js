import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import {
  accept,
  availability,
  chooseHospital,
  decline,
  getDashboard,
  hospitalOptions,
  location,
  progress,
  withdrawHospitalChoice,
} from '../controllers/driver.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { availabilitySchema, emergencyIdParamSchema, locationSchema, missionStatusSchema } from '../validators/driver.schemas.js';
import { selectHospitalSchema } from '../validators/hospital.schemas.js';

// Driver routes (logged-in drivers only). CZ-4's /driver/emergencies/:id/timeline lives in timeline.routes.js.
const router = Router();
const byId = validate({ params: emergencyIdParamSchema });

router.use(requireAuth, requireRole(ROLES.DRIVER));
router.get('/dashboard', getDashboard);
router.patch('/availability', validate({ body: availabilitySchema }), availability);
// Live position (Stage 6): real GPS or labelled simulated GPS.
router.post('/location', validate({ body: locationSchema }), location);
router.post('/emergencies/:id/accept', byId, accept);
router.post('/emergencies/:id/decline', byId, decline);
// One validate() call for params + body: each call replaces req.validated, so two calls would lose the params.
router.post('/emergencies/:id/status', validate({ params: emergencyIdParamSchema, body: missionStatusSchema }), progress);
// Hospital step (Stage 5): top suitable hospitals (CZ-2, re-ranked live), choose one, or take the choice back.
router.get('/emergencies/:id/hospital-options', byId, hospitalOptions);
router.post('/emergencies/:id/hospital', validate({ params: emergencyIdParamSchema, body: selectHospitalSchema }), chooseHospital);
router.post('/emergencies/:id/hospital/withdraw', byId, withdrawHospitalChoice);

export default router;
