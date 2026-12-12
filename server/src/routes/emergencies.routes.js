import { Router } from 'express';
import { ambulanceOptions, create, getOne } from '../controllers/emergency.controller.js';
import { emergencyCreateLimiter } from '../middleware/rateLimits.js';
import { requireTrackingAccess } from '../middleware/trackingAccess.js';
import { validate } from '../middleware/validate.js';
import { emergencyCreateSchema, publicIdParamSchema } from '../validators/emergency.schemas.js';

// Patient routes. No account: every /:publicId route needs the X-Tracking-Token header.
// Request checks come from CZ-3 (validate + schemas): 400 VALIDATION_ERROR, or 422 OUT_OF_SERVICE_AREA for a
// pickup outside Jaipur. Stage 4 adds select-ambulance, search-again and cancel; CZ-4 adds /:publicId/timeline.
const router = Router();
const checkPublicId = validate({ params: publicIdParamSchema });

router.post('/', emergencyCreateLimiter, validate({ body: emergencyCreateSchema }), create);
router.get('/:publicId', checkPublicId, requireTrackingAccess, getOne);
router.get('/:publicId/ambulance-options', checkPublicId, requireTrackingAccess, ambulanceOptions);

export default router;
