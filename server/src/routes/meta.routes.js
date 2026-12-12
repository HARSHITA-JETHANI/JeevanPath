import { Router } from 'express';
import { getCategories, getServiceArea } from '../controllers/meta.controller.js';

const router = Router();

router.get('/categories', getCategories);
router.get('/service-area', getServiceArea);

export default router;
