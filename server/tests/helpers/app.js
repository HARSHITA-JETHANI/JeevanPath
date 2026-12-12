// HTTP test helpers (shared contract).
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { TEST_PASSWORD } from './factories.js';

export function createTestApp() {
  return createApp();
}

/** Returns a Supertest agent that is logged in as `user` (cookie stored in the agent). */
export async function loginAs(user, password = TEST_PASSWORD, app = createApp()) {
  const agent = request.agent(app);
  const response = await agent.post('/api/auth/login').send({ email: user.email, password });
  if (response.status !== 200) {
    throw new Error(`loginAs failed for ${user.email}: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return agent;
}
