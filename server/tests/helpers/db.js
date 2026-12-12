// Test database helpers (shared contract - CodeZero modules use these, but do not edit them).
// Uses the local MongoDB service. Each Vitest worker gets its own database "jeevanpath_test_<VITEST_POOL_ID>",
// which is dropped when tests connect and again when they finish.
//
// Typical use in a test file:
//   beforeAll(connectTestDb); afterEach(clearTestDb); afterAll(closeTestDb);

import mongoose from 'mongoose';
import '../../src/models/index.js';

const baseUri = (process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017').replace(/\/+$/, '');

export function testDbName() {
  return `jeevanpath_test_${process.env.VITEST_POOL_ID ?? '0'}`;
}

/** Connects, drops any leftovers, and builds indexes (incl. 2dsphere) for every registered model. */
export async function connectTestDb() {
  if (mongoose.connection.readyState !== 1) {
    await mongoose.connect(`${baseUri}/${testDbName()}`, { serverSelectionTimeoutMS: 5000 });
  }
  await mongoose.connection.dropDatabase();
  for (const model of Object.values(mongoose.models)) {
    await model.syncIndexes();
  }
}

/** Removes all documents but keeps collections and indexes. */
export async function clearTestDb() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

export async function closeTestDb() {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}
