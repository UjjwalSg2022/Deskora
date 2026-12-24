import { AppError } from '../../utils/app-error';
import { createSecret, sha256 } from '../../utils/secrets';
import type { TokenPurpose } from './auth-token.model';
import * as repository from './auth-token.repository';

const HOUR_MS = 60 * 60 * 1000;
const LIFETIME_MS: Record<TokenPurpose, number> = {
  verify_email: 24 * HOUR_MS,
  reset_password: HOUR_MS,
};

const invalid = () =>
  new AppError('TOKEN_INVALID', 'This link has expired or was already used. Request a new one.');

/** Creates a link token and cancels earlier ones for the same purpose. */
export async function issue(userId: string, purpose: TokenPurpose): Promise<string> {
  const token = createSecret();
  await repository.deleteUnused(userId, purpose);
  await repository.create({
    userId,
    purpose,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + LIFETIME_MS[purpose]),
  });
  return token;
}

/** Finds whose link this is without using it up. */
export async function peek(purpose: TokenPurpose, token: string): Promise<string> {
  const userId = await repository.findUserId(purpose, sha256(token));
  if (!userId) throw invalid();
  return userId;
}

export async function consume(purpose: TokenPurpose, token: string): Promise<string> {
  const userId = await repository.markUsed(purpose, sha256(token));
  if (!userId) throw invalid();
  return userId;
}

export const cancelAll = (userId: string) => repository.deleteUnused(userId);
