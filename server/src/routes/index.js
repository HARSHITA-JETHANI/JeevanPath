import { Router } from 'express';
import { getHealth } from '../controllers/meta.controller.js';
import authRoutes from './auth.routes.js';
import driverRoutes from './driver.routes.js';
import emergencyRoutes from './emergencies.routes.js';
import hospitalRoutes from './hospital.routes.js';
import metaRoutes from './meta.routes.js';
import timelineRoutes from './timeline.routes.js';

// All routes are mounted under /api in app.js. Only Claude edits this file;
// CodeZero modules' routers (e.g. CZ-4 timeline.routes.js) are mounted here during integration.
const router = Router();

router.get('/health', getHealth);
router.use('/meta', metaRoutes);
router.use('/auth', authRoutes);
router.use('/emergencies', emergencyRoutes);
router.use(timelineRoutes); // CZ-4: full paths /emergencies/:publicId/timeline, /driver/..., /hospital/...
router.use('/driver', driverRoutes);
router.use('/hospital', hospitalRoutes);

export default router;
