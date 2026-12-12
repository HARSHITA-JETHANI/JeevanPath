// Zod schema for staff login (Claude-owned; uses CZ-3's validate() middleware).
// Plain strings only, which also blocks NoSQL operator injection such as { "email": { "$gt": "" } }.
// Deliberately loose: a wrong email format and a wrong password both end in the same 401 from authService.

import { z } from 'zod';

export const loginSchema = z.object(
  {
    email: z
      .string({ error: 'Email is required' })
      .trim()
      .min(1, { error: 'Email is required' })
      .max(254, { error: 'Email is too long' }),
    password: z
      .string({ error: 'Password is required' })
      .min(1, { error: 'Password is required' })
      .max(128, { error: 'Password is too long' }),
  },
  { error: 'Request body must be a JSON object' },
);
