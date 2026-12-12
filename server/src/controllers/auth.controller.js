import {
  SESSION_COOKIE,
  authenticate,
  getStaffProfile,
  sessionCookieOptions,
  signSessionToken,
} from '../services/authService.js';
import { ApiError } from '../utils/ApiError.js';
import { sendSuccess } from '../utils/respond.js';

// Minimal type checks. Requiring plain strings also blocks NoSQL operator injection such as
// { "email": { "$gt": "" } }. These checks move to validate() schemas once CZ-3 is integrated (Stage 3).
function readCredentials(body) {
  const { email, password } = body ?? {};
  const details = [];
  if (typeof email !== 'string' || email.trim() === '' || email.length > 254) {
    details.push({ field: 'email', message: 'Email is required' });
  }
  if (typeof password !== 'string' || password === '' || password.length > 128) {
    details.push({ field: 'password', message: 'Password is required' });
  }
  if (details.length > 0) throw new ApiError(400, 'VALIDATION_ERROR', 'Some fields are invalid', details);
  return { email, password };
}

export async function login(req, res) {
  const { email, password } = readCredentials(req.body);
  const user = await authenticate(email, password);
  res.cookie(SESSION_COOKIE, signSessionToken(user), sessionCookieOptions());
  sendSuccess(res, await getStaffProfile(user));
}

export function logout(_req, res) {
  const { maxAge, ...clearOptions } = sessionCookieOptions();
  res.clearCookie(SESSION_COOKIE, clearOptions);
  sendSuccess(res, { loggedOut: true });
}

export async function me(req, res) {
  sendSuccess(res, await getStaffProfile(req.user));
}
