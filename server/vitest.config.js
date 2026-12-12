import { defineConfig } from 'vitest/config';

// Tests use the local MongoDB service. Each Vitest worker gets its own database
// (jeevanpath_test_<VITEST_POOL_ID>) so test files can run in parallel safely.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    pool: 'forks',
    testTimeout: 15000,
    hookTimeout: 30000,
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-only-jwt-secret-not-for-real-use-0000000000',
      BCRYPT_ROUNDS: '4',
      MONGODB_TEST_URI: process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017',
      ROUTING_MODE: 'osrm',
    },
  },
});
