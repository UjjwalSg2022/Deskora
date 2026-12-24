import { hash, verify, type Options } from '@node-rs/argon2';
import { dictionary } from '@zxcvbn-ts/language-common';

// Argon2id is this library's default algorithm. The numbers are the OWASP minimum:
// 19 MiB of memory, 2 passes, 1 lane.
const ARGON2_OPTIONS: Options = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

const commonPasswords = new Set(dictionary['passwords-common']);

export const isCommonPassword = (password: string) => commonPasswords.has(password.toLowerCase());

// The same letter can be typed as different Unicode sequences on different
// keyboards. Normalizing makes them the same password.
const normalize = (password: string) => password.normalize('NFKC');

export const hashPassword = (password: string) => hash(normalize(password), ARGON2_OPTIONS);

const unknownUserHash = hashPassword('no account has this password');

/**
 * Without a stored hash it still does the full work and answers false, so response
 * time does not reveal whether an account exists.
 */
export async function verifyPassword(
  storedHash: string | undefined,
  password: string,
): Promise<boolean> {
  const matches = await verify(storedHash ?? (await unknownUserHash), normalize(password));
  return storedHash !== undefined && matches;
}
