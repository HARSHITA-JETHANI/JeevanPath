import { Router } from 'express';
import { ambulanceOptions, cancel, create, getOne, retrySearch, select } from '../controllers/emergency.controller.js';
import { emergencyCreateLimiter } from '../middleware/rateLimits.js';
import { requireTrackingAccess } from '../middleware/trackingAccess.js';
import { validate } from '../middleware/validate.js';
import {
  cancelEmergencySchema,
  emergencyCreateSchema,
  publicIdParamSchema,
  selectAmbulanceSchema,
} from '../validators/emergency.schemas.js';

// Patient routes. No account: every /:publicId route needs the X-Tracking-Token header.
// Request checks come from validate() and the Zod schemas: 400 VALIDATION_ERROR, or 422 OUT_OF_SERVICE_AREA for a
// pickup outside Jaipur. The /:publicId/timeline lives in timeline.routes.js.
const router = Router();
const patient = [validate({ params: publicIdParamSchema }), requireTrackingAccess];

router.post('/', emergencyCreateLimiter, validate({ body: emergencyCreateSchema }), create);
router.get('/:publicId', ...patient, getOne);
router.get('/:publicId/ambulance-options', ...patient, ambulanceOptions);
router.post('/:publicId/select-ambulance', ...patient, validate({ body: selectAmbulanceSchema }), select);
router.post('/:publicId/search-again', ...patient, retrySearch);
router.post('/:publicId/cancel', ...patient, validate({ body: cancelEmergencySchema }), cancel);

export default router;
