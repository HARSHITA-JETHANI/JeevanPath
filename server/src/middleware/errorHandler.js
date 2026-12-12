import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

// Every error response has the same shape: { success: false, error: { code, message, details? } }.

export function notFoundHandler(req, _res, next) {
  next(new ApiError(404, 'NOT_FOUND', `Route ${req.method} ${req.originalUrl} does not exist`));
}

function toApiError(err) {
  if (err instanceof ApiError) return err;

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return new ApiError(400, 'VALIDATION_ERROR', 'Some fields are invalid', details);
  }
  if (err instanceof mongoose.Error.CastError) {
    return new ApiError(400, 'VALIDATION_ERROR', `Invalid value for ${err.path}`, [{ field: err.path, message: 'Invalid value' }]);
  }
  if (err?.code === 11000) {
    return new ApiError(409, 'CONFLICT', 'A record with the same unique value already exists');
  }
  if (err?.type === 'entity.parse.failed') {
    return new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  }
  if (err?.type === 'entity.too.large') {
    return new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  }
  return new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong on the server');
}

// Express recognises error handlers by their 4 parameters, so `_next` must stay.
export function errorHandler(err, _req, res, _next) {
  const apiError = toApiError(err);
  if (apiError.statusCode >= 500 && !env.isTest) console.error(err);

  const body = { code: apiError.code, message: apiError.message };
  if (apiError.details !== undefined) body.details = apiError.details;
  res.status(apiError.statusCode).json({ success: false, error: body });
}
