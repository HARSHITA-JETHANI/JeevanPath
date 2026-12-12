import mongoose from 'mongoose';
import { User } from '../models/index.js';
import { SESSION_COOKIE, verifySessionToken } from '../services/authService.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Requires a valid staff session cookie. On success sets:
 *   req.user  - the User document (driver or hospital staff)
 *   req.actor - { type, userId, displayName } used by lifecycle and timeline services
 */
export async function requireAuth(req, _res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in to continue');

  let payload;
  try {
    payload = verifySessionToken(token);
  } catch {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Your session has expired. Please log in again');
  }

  const user = mongoose.isValidObjectId(payload.sub) ? await User.findById(payload.sub) : null;
  if (!user || !user.isActive) throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in to continue');

  req.user = user;
  req.actor = { type: user.role, userId: user._id, displayName: user.name };
  next();
}

/** Use after requireAuth: requireRole(ROLES.DRIVER) or requireRole(ROLES.HOSPITAL_STAFF). */
export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new ApiError(401, 'UNAUTHENTICATED', 'Please log in to continue'));
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to perform this action'));
    }
    return next();
  };
}
