import { Router } from 'express';
import { ambulanceOptions, create, getOne } from '../controllers/emergency.controller.js';
import { emergencyCreateLimiter } from '../middleware/rateLimits.js';
import { requireTrackingAccess } from '../middleware/trackingAccess.js';

// Patient routes. No account: every /:publicId route needs the X-Tracking-Token header.
// CZ-3 integration (Stage 3) adds validate(...) middleware to POST / and the /:publicId params.
// Stage 4 adds select-ambulance, search-again and cancel; CZ-4 adds /:publicId/timeline.
const router = Router();

router.post('/', emergencyCreateLimiter, create);
router.get('/:publicId', requireTrackingAccess, getOne);
router.get('/:publicId/ambulance-options', requireTrackingAccess, ambulanceOptions);

export default router;
