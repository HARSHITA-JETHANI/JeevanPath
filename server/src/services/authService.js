import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ROLES } from '../config/constants.js';
import { Ambulance, Hospital, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { fromGeoPoint } from '../utils/geoPoint.js';

export const SESSION_COOKIE = 'jeevanpath_session';

export function sessionCookieOptions() {
  return {
    httpOnly: true, // JavaScript in the browser cannot read it (limits damage from XSS)
    sameSite: 'strict', // not sent on cross-site requests (CSRF protection)
    secure: env.COOKIE_SECURE, // true when served over HTTPS
    path: '/',
    maxAge: env.JWT_EXPIRES_HOURS * 60 * 60 * 1000,
  };
}

export function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, env.BCRYPT_ROUNDS);
}

// Compared against when the email does not exist, so both cases take about the same time.
let dummyHashPromise;
function dummyHash() {
  dummyHashPromise ??= bcrypt.hash('jeevanpath-timing-equaliser', env.BCRYPT_ROUNDS);
  return dummyHashPromise;
}

/** Returns the user for valid credentials; otherwise throws the same 401 for every failure reason. */
export async function authenticate(email, password) {
  const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash');
  const passwordMatches = await bcrypt.compare(password, user?.passwordHash ?? (await dummyHash()));
  if (!user || !passwordMatches || !user.isActive) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password');
  }
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  return user;
}

export function signSessionToken(user) {
  return jwt.sign({ role: user.role }, env.JWT_SECRET, {
    subject: String(user._id),
    expiresIn: `${env.JWT_EXPIRES_HOURS}h`,
    algorithm: 'HS256',
  });
}

export function verifySessionToken(token) {
  return jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
}

/** What the dashboards need after login: the user plus their ambulance or hospital summary. */
export async function getStaffProfile(user) {
  const profile = {
    user: { id: String(user._id), name: user.name, email: user.email, phone: user.phone, role: user.role },
    ambulance: null,
    hospital: null,
  };

  if (user.role === ROLES.DRIVER) {
    const ambulance = await Ambulance.findOne({ driver: user._id }).lean();
    if (ambulance) {
      profile.ambulance = {
        id: String(ambulance._id),
        registrationNumber: ambulance.registrationNumber,
        vehicleLevel: ambulance.vehicleLevel,
        equipment: ambulance.equipment,
        patientCapacity: ambulance.patientCapacity,
        operatorName: ambulance.operatorName,
        status: ambulance.status,
        location: fromGeoPoint(ambulance.location),
        lastLocationAt: ambulance.lastLocationAt,
      };
    }
  }

  if (user.role === ROLES.HOSPITAL_STAFF && user.hospital) {
    const hospital = await Hospital.findById(user.hospital).lean();
    if (hospital) {
      profile.hospital = {
        id: String(hospital._id),
        name: hospital.name,
        address: hospital.address,
        location: fromGeoPoint(hospital.location),
        acceptingEmergencies: hospital.acceptingEmergencies,
      };
    }
  }

  return profile;
}
