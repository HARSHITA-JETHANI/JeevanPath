import {
  SESSION_COOKIE,
  authenticate,
  getStaffProfile,
  sessionCookieOptions,
  signSessionToken,
} from '../services/authService.js';
import { sendSuccess } from '../utils/respond.js';

// req.body has already been checked by validate({ body: loginSchema }) in auth.routes.js.
export async function login(req, res) {
  const { email, password } = req.body;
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
