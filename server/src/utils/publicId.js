import { randomInt } from 'node:crypto';

// Human-friendly emergency reference such as JVP-7K3QX9. It identifies a request but grants NO access
// on its own - the secret tracking token is also required. Look-alike characters (0/O, 1/I/L) are excluded.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LENGTH = 6;

export const PUBLIC_ID_PATTERN = /^JVP-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

export function generatePublicId() {
  let suffix = '';
  for (let i = 0; i < LENGTH; i += 1) suffix += ALPHABET[randomInt(ALPHABET.length)];
  return `JVP-${suffix}`;
}
