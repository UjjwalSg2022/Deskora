import { AppError } from '../../utils/app-error';
import { createSecret, sha256 } from '../../utils/secrets';
import type { TokenPurpose } from './auth-token.model';
import * as repository from './auth-token.repository';
import type { Audience, Principal } from './principal';

const HOUR_MS = 60 * 60 * 1000;
const LIFETIME_MS: Record<TokenPurpose, number> = {
  verify_email: 24 * HOUR_MS,
  activate_customer: 24 * HOUR_MS,
  reset_password: HOUR_MS,
};

const invalid = () =>
  new AppError('TOKEN_INVALID', 'This link has expired or was already used. Request a new one.');

/** Creates a link token and cancels earlier ones for the same purpose. */
export async function issue(principal: Principal, purpose: TokenPurpose): Promise<string> {
  const token = createSecret();
  await repository.deleteUnused(principal, purpose);
  await repository.create(principal, {
    purpose,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + LIFETIME_MS[purpose]),
  });
  return token;
}

/** Finds whose link this is without using it up. */
export async function peek(
  audience: Audience,
  purpose: TokenPurpose,
  token: string,
): Promise<string> {
  const principalId = await repository.findPrincipalId(audience, purpose, sha256(token));
  if (!principalId) throw invalid();
  return principalId;
}

export async function consume(
  audience: Audience,
  purpose: TokenPurpose,
  token: string,
): Promise<string> {
  const principalId = await repository.markUsed(audience, purpose, sha256(token));
  if (!principalId) throw invalid();
  return principalId;
}

export const cancelAll = (principal: Principal) => repository.deleteUnused(principal);
export { deleteForOrganization } from './auth-token.repository';
