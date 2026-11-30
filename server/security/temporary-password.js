import { randomInt } from 'node:crypto';
import { temporaryPasswordSchema } from '../../shared/dist/schemas/user.schema.js';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export function generateTemporaryPassword() {
  while (true) {
    const password = Array.from({ length: 24 }, () => alphabet[randomInt(alphabet.length)]).join('');
    // Reject the whole draw to keep the accepted passwords uniformly distributed.
    if (temporaryPasswordSchema.safeParse(password).success) return password;
  }
}
