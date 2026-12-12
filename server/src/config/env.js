// Central, validated configuration. Every other file reads settings from `env`, never from process.env.
// Values come from server/.env (loaded by `node --env-file-if-exists=.env`) or from vitest.config.js in tests.
// `env` is a plain mutable object on purpose: tests may temporarily change a value (e.g. env.ROUTING_MODE).

const isTest = process.env.NODE_ENV === 'test';

function readString(name, fallback) {
  const value = process.env[name];
  return value === undefined || value.trim() === '' ? fallback : value.trim();
}

function readNumber(name, fallback, { min = -Infinity, max = Infinity, integer = false } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`Environment variable ${name} must be a${integer ? 'n integer' : ' number'} between ${min} and ${max} (got "${raw}")`);
  }
  return value;
}

function readBoolean(name, fallback) {
  const raw = readString(name, undefined);
  if (raw === undefined) return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`Environment variable ${name} must be "true" or "false" (got "${raw}")`);
}

function readOneOf(name, allowed, fallback) {
  const value = readString(name, fallback);
  if (!allowed.includes(value)) {
    throw new Error(`Environment variable ${name} must be one of: ${allowed.join(', ')} (got "${value}")`);
  }
  return value;
}

const JWT_SECRET = readString('JWT_SECRET', isTest ? 'test-only-jwt-secret-not-for-real-use-0000000000' : undefined);
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be set to at least 32 characters. Copy server/.env.example to server/.env and set it.');
}

export const env = {
  NODE_ENV: readString('NODE_ENV', 'development'),
  isTest,
  // API_PORT (not PORT): tools such as preview runners set PORT for the whole process tree, which would
  // otherwise make the API take the client's port.
  API_PORT: readNumber('API_PORT', 5000, { min: 1, max: 65535, integer: true }),

  MONGODB_URI: readString('MONGODB_URI', 'mongodb://127.0.0.1:27017/jeevanpath'),
  MONGODB_TEST_URI: readString('MONGODB_TEST_URI', 'mongodb://127.0.0.1:27017'),

  JWT_SECRET,
  JWT_EXPIRES_HOURS: readNumber('JWT_EXPIRES_HOURS', 8, { min: 1, max: 72 }),
  COOKIE_SECURE: readBoolean('COOKIE_SECURE', false),
  BCRYPT_ROUNDS: readNumber('BCRYPT_ROUNDS', 12, { min: 4, max: 15, integer: true }),
  CLIENT_ORIGIN: readString('CLIENT_ORIGIN', 'http://localhost:5173'),

  OSRM_BASE_URL: readString('OSRM_BASE_URL', 'https://router.project-osrm.org').replace(/\/+$/, ''),
  OSRM_TIMEOUT_MS: readNumber('OSRM_TIMEOUT_MS', 4000, { min: 500, max: 30000, integer: true }),
  ROUTING_MODE: readOneOf('ROUTING_MODE', ['osrm', 'straight_line'], 'osrm'),
  FALLBACK_SPEED_KMH: readNumber('FALLBACK_SPEED_KMH', 30, { min: 5, max: 120 }),
  ROAD_FACTOR: readNumber('ROAD_FACTOR', 1.3, { min: 1, max: 3 }),

  AMBULANCE_SEARCH_RADIUS_KM: readNumber('AMBULANCE_SEARCH_RADIUS_KM', 25, { min: 1, max: 100 }),
  AMBULANCE_SHORTLIST_SIZE: readNumber('AMBULANCE_SHORTLIST_SIZE', 15, { min: 1, max: 50, integer: true }),
  AMBULANCE_STALE_MINUTES: readNumber('AMBULANCE_STALE_MINUTES', 10, { min: 1, max: 1440 }),
  HOSPITAL_RECOMMENDATION_LIMIT: readNumber('HOSPITAL_RECOMMENDATION_LIMIT', 3, { min: 1, max: 10, integer: true }),
  DRIVER_RESPONSE_SECONDS: readNumber('DRIVER_RESPONSE_SECONDS', 120, { min: 10, max: 600, integer: true }),
  ETA_REFRESH_SECONDS: readNumber('ETA_REFRESH_SECONDS', 60, { min: 10, max: 600, integer: true }),
  LOCATION_MIN_INTERVAL_SECONDS: readNumber('LOCATION_MIN_INTERVAL_SECONDS', 3, { min: 0, max: 60 }),

  // DEMO ONLY: the API keeps seeded ambulances searchable (simulated heartbeat every 60 s). Off in tests and production.
  DEMO_HEARTBEAT: readBoolean('DEMO_HEARTBEAT', !isTest && process.env.NODE_ENV !== 'production'),

  SEED_DEMO_PASSWORD: readString('SEED_DEMO_PASSWORD', undefined),
};
