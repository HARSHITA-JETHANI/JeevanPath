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

/** POST /driver/location - the phone's position. Jaipur-only is checked in the service (clear 422 message). */
export const locationSchema = z.object(
  {
    lat: z.number({ error: 'lat must be a number' }).min(-90, { error: 'lat must be between -90 and 90' }).max(90, { error: 'lat must be between -90 and 90' }),
    lng: z.number({ error: 'lng must be a number' }).min(-180, { error: 'lng must be between -180 and 180' }).max(180, { error: 'lng must be between -180 and 180' }),
    source: z.enum(['GPS', 'SIMULATED'], { error: 'source must be GPS or SIMULATED' }),
    accuracyMeters: z.number({ error: 'accuracyMeters must be a number' }).min(0).max(100000).optional(),
  },
  { error: 'Request body must be a JSON object' },
);
