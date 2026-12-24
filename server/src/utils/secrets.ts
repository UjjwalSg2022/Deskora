import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits, safe to put in a link or a cookie. */
export const createSecret = () => randomBytes(32).toString('base64url');

/**
 * For random secrets only. They cannot be guessed, so a fast hash is enough.
 * Passwords can be guessed and need the slow hash in password.ts.
 */
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
