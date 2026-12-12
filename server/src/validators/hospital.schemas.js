// Zod schemas for the hospital step (Claude-owned; used with CZ-3's validate() middleware).
import { z } from 'zod';
import { BED_TYPES, LIMITS } from '../config/constants.js';

const objectId = (name) =>
  z.string({ error: `${name} must be text` }).regex(/^[0-9a-fA-F]{24}$/, { error: `${name} must be a 24-character hex id` });

const jsonObject = { error: 'Request body must be a JSON object' };

/** Driver: POST /driver/emergencies/:id/hospital */
export const selectHospitalSchema = z.object({ hospitalId: objectId('hospitalId') }, jsonObject);

/** Hospital: POST /hospital/emergencies/:id/reject */
export const rejectHospitalSchema = z.object(
  {
    reason: z
      .string({ error: 'reason must be text' })
      .trim()
      .max(LIMITS.NOTE_MAX, { error: `reason must be at most ${LIMITS.NOTE_MAX} characters` })
      .optional()
      .default(''),
  },
  jsonObject,
);

const freeBeds = z
  .number({ error: 'must be a number' })
  .int({ error: 'must be a whole number' })
  .min(0, { error: 'cannot be negative' })
  .max(10000, { error: 'is too large' });

/** Hospital: PATCH /hospital/capacity  { beds?: { icu?: 3, ... }, acceptingEmergencies?: boolean } */
export const capacitySchema = z
  .object(
    {
      beds: z
        .object(Object.fromEntries(Object.values(BED_TYPES).map((type) => [type, freeBeds.optional()])))
        .strict({ error: `beds may only contain ${Object.values(BED_TYPES).join(', ')}` })
        .optional(),
      acceptingEmergencies: z.boolean({ error: 'acceptingEmergencies must be true or false' }).optional(),
    },
    jsonObject,
  )
  .refine((v) => v.beds !== undefined || v.acceptingEmergencies !== undefined, {
    error: 'Send beds and/or acceptingEmergencies',
  });
