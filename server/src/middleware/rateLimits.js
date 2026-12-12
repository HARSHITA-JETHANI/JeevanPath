import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

function limiter({ windowMinutes, limit, message }) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => env.isTest,
    handler: (_req, _res, next) => next(new ApiError(429, 'RATE_LIMITED', message)),
  });
}

export const loginLimiter = limiter({
  windowMinutes: 15,
  limit: 10,
  message: 'Too many login attempts. Please try again in 15 minutes.',
});

// Used from Stage 2 on POST /api/emergencies.
export const emergencyCreateLimiter = limiter({
  windowMinutes: 10,
  limit: 5,
  message: 'Too many emergency requests from this device. If this is a real emergency, call 112.',
});

// GET /api/meta/geocode - protects the shared OpenStreetMap address service.
export const geocodeLimiter = limiter({
  windowMinutes: 1,
  limit: 20,
  message: 'Too many address searches. Please wait a moment, use your location, or tap the map.',
});
