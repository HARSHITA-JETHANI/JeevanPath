// Zod schemas for driver routes (Claude-owned; used with CZ-3's validate() middleware).
import { z } from 'zod';
import { DRIVER_PROGRESS_STATUSES } from '../services/lifecycle/dispatchService.js';

export const emergencyIdParamSchema = z.object({
  id: z.string({ error: 'id must be text' }).regex(/^[0-9a-fA-F]{24}$/, { error: 'id must be a 24-character hex id' }),
});

export const availabilitySchema = z.object(
  { available: z.boolean({ error: 'available must be true or false' }) },
  { error: 'Request body must be a JSON object' },
);

export const missionStatusSchema = z.object(
  { status: z.enum(DRIVER_PROGRESS_STATUSES, { error: `status must be one of ${DRIVER_PROGRESS_STATUSES.join(', ')}` }) },
  { error: 'Request body must be a JSON object' },
);
