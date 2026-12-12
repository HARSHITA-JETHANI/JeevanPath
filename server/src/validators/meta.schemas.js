// Zod schema for the address search (Claude-owned; used with CZ-3's validate() middleware).
import { z } from 'zod';

export const geocodeQuerySchema = z.object({
  q: z
    .string({ error: 'q must be text' })
    .trim()
    .min(3, { error: 'Type at least 3 characters' })
    .max(200, { error: 'Address must be at most 200 characters' }),
});
