// Request validation middleware (CZ-3).
//
//   router.post('/:publicId/cancel', validate({ params: publicIdParamSchema, body: cancelEmergencySchema }), handler)
//
// Each key is an optional Zod schema. On success, req.body is replaced by the parsed body (trimmed, normalised,
// unknown keys removed) and every parsed part is available as req.validated = { body?, params?, query? }.
// req.query is read-only in Express 5 and req.params is left untouched: read them from req.validated.
//
// On failure, next(ApiError) with details = [{ field, message }] for EVERY issue:
//   - body issues use the dotted path ("pickup.lat"); an issue on the whole body uses "body";
//   - params/query issues are prefixed ("params.publicId", "query.page"); whole-part issues use "params"/"query".
// If the ONLY problems are pickup points outside the service area (see isServiceAreaIssue in
// validators/emergency.schemas.js) -> 422 OUT_OF_SERVICE_AREA; otherwise 400 VALIDATION_ERROR.

import { z } from 'zod';
import { ApiError } from '../utils/ApiError.js';
import { isServiceAreaIssue } from '../validators/emergency.schemas.js';

const PARTS = ['body', 'params', 'query'];

export const OUT_OF_SERVICE_AREA_MESSAGE = 'JeevanPath currently serves only Jaipur. For emergencies elsewhere, call 112.';

function fieldFor(part, path) {
  const dotted = (path ?? []).map((segment) => String(segment)).join('.');
  if (part === 'body') return dotted || 'body';
  return dotted ? `${part}.${dotted}` : part;
}

function toDetail(part, issue) {
  return { field: fieldFor(part, issue.path), message: issue.message };
}

function isZodError(err) {
  return err instanceof z.ZodError || err instanceof z.core.$ZodError;
}

/** Builds the ApiError for a list of { part, issue } pairs. */
function buildValidationError(failures) {
  const details = failures.map(({ part, issue }) => toDetail(part, issue));
  const onlyServiceArea = failures.length > 0 && failures.every(({ issue }) => isServiceAreaIssue(issue));
  if (onlyServiceArea) {
    return new ApiError(422, 'OUT_OF_SERVICE_AREA', OUT_OF_SERVICE_AREA_MESSAGE, details);
  }
  return new ApiError(400, 'VALIDATION_ERROR', 'Some fields are invalid', details);
}

/**
 * validate({ body, params, query }) -> async Express middleware.
 * Works with synchronous and asynchronous schemas (safeParseAsync handles both).
 */
export function validate(schemas = {}) {
  const parts = PARTS.filter((part) => schemas[part] !== undefined);

  return async function validateRequest(req, _res, next) {
    try {
      const failures = [];
      const validated = {};

      for (const part of parts) {
        let result;
        try {
          result = await schemas[part].safeParseAsync(req[part]);
        } catch (err) {
          // A transform/refinement that throws a ZodError is reported like any other issue.
          if (!isZodError(err)) throw err;
          result = { success: false, error: err };
        }
        if (result.success) validated[part] = result.data;
        else for (const issue of result.error.issues) failures.push({ part, issue });
      }

      if (failures.length) return next(buildValidationError(failures));

      if ('body' in validated) req.body = validated.body;
      req.validated = validated;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export default validate;
