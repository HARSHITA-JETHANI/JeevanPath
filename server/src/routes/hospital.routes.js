import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import { acknowledge, capacity, complete, getDashboard, reject } from '../controllers/hospital.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { emergencyIdParamSchema } from '../validators/driver.schemas.js';
import { capacitySchema, rejectHospitalSchema } from '../validators/hospital.schemas.js';

// Hospital staff routes. CZ-4's /hospital/emergencies/:id/timeline lives in timeline.routes.js.
const router = Router();
const byId = validate({ params: emergencyIdParamSchema });

router.use(requireAuth, requireRole(ROLES.HOSPITAL_STAFF));
router.get('/dashboard', getDashboard);
router.patch('/capacity', validate({ body: capacitySchema }), capacity);
router.post('/emergencies/:id/acknowledge', byId, acknowledge);
// One validate() call for params + body (each call replaces req.validated).
router.post('/emergencies/:id/reject', validate({ params: emergencyIdParamSchema, body: rejectHospitalSchema }), reject);
router.post('/emergencies/:id/complete', byId, complete);

export default router;
