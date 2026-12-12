import { Router } from 'express';
import { geocode, getCategories, getServiceArea } from '../controllers/meta.controller.js';
import { geocodeLimiter } from '../middleware/rateLimits.js';
import { validate } from '../middleware/validate.js';
import { geocodeQuerySchema } from '../validators/meta.schemas.js';

const router = Router();

router.get('/categories', getCategories);
router.get('/service-area', getServiceArea);
// Typed address -> points inside Jaipur (OpenStreetMap Nominatim). Public: patients have no account.
router.get('/geocode', geocodeLimiter, validate({ query: geocodeQuerySchema }), geocode);

export default router;