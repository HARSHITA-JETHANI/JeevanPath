import { Router } from 'express';
import { z } from 'zod';
import { ROLES } from '../config/constants.js';
import { driverTimeline, hospitalTimeline, patientTimeline } from '../controllers/timeline.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { requireTrackingAccess } from '../middleware/trackingAccess.js';
import { validate } from '../middleware/validate.js';
import { publicIdParamSchema } from '../validators/emergency.schemas.js';

// Timeline routes (CZ-4). Full paths, mounted inside the /api router with router.use(timelineRoutes).
const objectIdParamSchema = z.object({
  id: z.string({ error: 'id must be text' }).regex(/^[0-9a-fA-F]{24}$/, { error: 'id must be a 24-character hex id' }),
});

const router = Router();

router.get('/emergencies/:publicId/timeline', validate({ params: publicIdParamSchema }), requireTrackingAccess, patientTimeline);

router.get(
  '/driver/emergencies/:id/timeline',
  requireAuth,
  requireRole(ROLES.DRIVER),
  validate({ params: objectIdParamSchema }),
  driverTimeline,
);

router.get(
  '/hospital/emergencies/:id/timeline',
  requireAuth,
  requireRole(ROLES.HOSPITAL_STAFF),
  validate({ params: objectIdParamSchema }),
  hospitalTimeline,
);

export default router;
