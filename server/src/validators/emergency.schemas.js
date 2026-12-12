// Zod schemas for patient emergency requests (CZ-3). Pure: no database access.
// Use with middleware/validate.js, e.g. router.post('/', validate({ body: emergencyCreateSchema }), create).
//
// Service-area marker: a pickup that is a valid coordinate but outside Jaipur produces a Zod issue
//   { code: 'custom', path: ['pickup'], params: { reason: SERVICE_AREA_ISSUE }, message }
// validate() recognises it with isServiceAreaIssue(issue) - never by message text - and answers
// 422 OUT_OF_SERVICE_AREA when it is the only problem.

import { z } from 'zod';
import { LIMITS, PHONE_E164_INDIA, PICKUP_SOURCE } from '../config/constants.js';
import { CATEGORY_KEYS } from '../config/emergencyCategories.js';
import { isValidLatLng, isWithinServiceArea, SERVICE_AREA } from '../config/serviceArea.js';
import { PUBLIC_ID_PATTERN } from '../utils/publicId.js';

export const SERVICE_AREA_ISSUE = 'OUT_OF_SERVICE_AREA';

/** True for the custom issue the pickup schema adds when the point is outside the service area. */
export function isServiceAreaIssue(issue) {
  return issue?.code === 'custom' && issue.params?.reason === SERVICE_AREA_ISSUE;
}

// C0 and C1 control characters (includes NUL, tab, newline, DEL).
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/;
const OBJECT_ID_HEX = /^[0-9a-fA-F]{24}$/;

const trimmedString = (max, label) =>
  z.string({ error: `${label} must be text` }).trim().max(max, { error: `${label} must be at most ${max} characters` });

/**
 * Indian mobile numbers in common written forms -> E.164 "+91XXXXXXXXXX".
 * Accepts "+919812345678", "9812345678", "+91 98123-45678", "09812345678" (spaces, hyphens, dots and brackets ignored).
 * Anything else is returned unchanged and then fails the PHONE_E164_INDIA check.
 */
export function normaliseIndianPhone(value) {
  const compact = value.trim().replace(/[\s\-().]/g, '');
  if (/^\+91\d{10}$/.test(compact)) return compact;
  if (/^0\d{10}$/.test(compact)) return `+91${compact.slice(1)}`;
  if (/^\d{10}$/.test(compact)) return `+91${compact}`;
  return compact;
}

const phoneSchema = z
  .string({ error: 'phone must be text' })
  .transform(normaliseIndianPhone)
  .pipe(z.string().regex(PHONE_E164_INDIA, { error: 'phone must be a valid Indian mobile number, e.g. +919812345678' }));

const patientNameSchema = z
  .string({ error: 'patientName must be text' })
  .trim()
  .min(LIMITS.PATIENT_NAME_MIN, { error: `patientName must be at least ${LIMITS.PATIENT_NAME_MIN} characters` })
  .max(LIMITS.PATIENT_NAME_MAX, { error: `patientName must be at most ${LIMITS.PATIENT_NAME_MAX} characters` })
  .refine((value) => !CONTROL_CHARS.test(value), { error: 'patientName must not contain control characters' });

const pickupSchema = z
  .object(
    {
      lat: z.number({ error: 'pickup.lat must be a number' }).min(-90).max(90),
      lng: z.number({ error: 'pickup.lng must be a number' }).min(-180).max(180),
      address: trimmedString(LIMITS.ADDRESS_MAX, 'pickup.address').default(''),
      source: z.enum(Object.values(PICKUP_SOURCE), {
        error: `pickup.source must be one of ${Object.values(PICKUP_SOURCE).join(', ')}`,
      }),
    },
    { error: 'pickup must be an object { lat, lng, address?, source }' },
  )
  // Lives on `pickup`, not the root: Zod 4 skips an object's refinements once that object has issues, so a
  // root-level check would hide this issue whenever another field (e.g. phone) is also invalid.
  .superRefine((pickup, ctx) => {
    if (isValidLatLng(pickup) && !isWithinServiceArea(pickup)) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: `Pickup location is outside the ${SERVICE_AREA.city} service area`,
        params: { reason: SERVICE_AREA_ISSUE },
        input: { lat: pickup.lat, lng: pickup.lng },
      });
    }
  });

/** Body of POST /api/emergencies. Unknown keys (status, ambulance, publicId, ...) are stripped. */
export const emergencyCreateSchema = z.object(
  {
    patientName: patientNameSchema,
    phone: phoneSchema,
    category: z.enum(CATEGORY_KEYS, { error: `category must be one of ${CATEGORY_KEYS.join(', ')}` }),
    patientCount: z
      .number({ error: 'patientCount must be a number' })
      .int({ error: 'patientCount must be a whole number' })
      .min(LIMITS.PATIENT_COUNT_MIN, { error: `patientCount must be at least ${LIMITS.PATIENT_COUNT_MIN}` })
      .max(LIMITS.PATIENT_COUNT_MAX, { error: `patientCount must be at most ${LIMITS.PATIENT_COUNT_MAX}` }),
    additionalInfo: trimmedString(LIMITS.ADDITIONAL_INFO_MAX, 'additionalInfo').default(''),
    pickup: pickupSchema,
  },
  { error: 'Request body must be a JSON object' },
);

/** Body of POST /api/emergencies/:publicId/select-ambulance (Stage 4). */
export const selectAmbulanceSchema = z.object(
  {
    ambulanceId: z.string({ error: 'ambulanceId must be text' }).regex(OBJECT_ID_HEX, { error: 'ambulanceId must be a 24-character hex id' }),
  },
  { error: 'Request body must be a JSON object' },
);

/** Body of POST /api/emergencies/:publicId/cancel. A missing/empty body is allowed. */
export const cancelEmergencySchema = z.preprocess(
  (value) => (value === undefined || value === null ? {} : value),
  z.object(
    { reason: trimmedString(LIMITS.NOTE_MAX, 'reason').default('') },
    { error: 'Request body must be a JSON object' },
  ),
);

/** Route params for /api/emergencies/:publicId/... */
export const publicIdParamSchema = z.object({
  publicId: z.string({ error: 'publicId must be text' }).regex(PUBLIC_ID_PATTERN, { error: 'publicId must look like JVP-7K3QX9' }),
});
