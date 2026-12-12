import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { accept, availability, decline, getDashboard, progress } from '../controllers/driver.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { availabilitySchema, emergencyIdParamSchema, missionStatusSchema } from '../validators/driver.schemas.js';

// Driver routes (logged-in drivers only). CZ-4's /driver/emergencies/:id/timeline lives in timeline.routes.js.
const router = Router();
const byId = validate({ params: emergencyIdParamSchema });

router.use(requireAuth, requireRole(ROLES.DRIVER));
router.get('/dashboard', getDashboard);
router.patch('/availability', validate({ body: availabilitySchema }), availability);
router.post('/emergencies/:id/accept', byId, accept);
router.post('/emergencies/:id/decline', byId, decline);
// One validate() call for params + body: each call replaces req.validated, so two calls would lose the params.
router.post('/emergencies/:id/status', validate({ params: emergencyIdParamSchema, body: missionStatusSchema }), progress);

export default router;
