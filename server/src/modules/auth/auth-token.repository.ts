import mongoose from 'mongoose';
import { AuthTokenModel, type TokenPurpose } from './auth-token.model';
import type { Audience, Principal } from './principal';

const usable = (audience: Audience, purpose: TokenPurpose, tokenHash: string) => ({
  ...audience,
  purpose,
  tokenHash,
  usedAt: null,
  expiresAt: mongoose.trusted({ $gt: new Date() }),
});

export async function create(
  principal: Principal,
  fields: { purpose: TokenPurpose; tokenHash: string; expiresAt: Date },
): Promise<void> {
  await AuthTokenModel.create({ ...principal, ...fields });
}

export async function findPrincipalId(
  audience: Audience,
  purpose: TokenPurpose,
  tokenHash: string,
) {
  const token = await AuthTokenModel.findOne(usable(audience, purpose, tokenHash)).exec();
  return token?.principalId.toString();
}

/** Atomic, so a link opened twice at the same moment still works only once. */
export async function markUsed(audience: Audience, purpose: TokenPurpose, tokenHash: string) {
  const token = await AuthTokenModel.findOneAndUpdate(usable(audience, purpose, tokenHash), {
    $set: { usedAt: new Date() },
  }).exec();
  return token?.principalId.toString();
}

export async function deleteUnused(principal: Principal, purpose?: TokenPurpose): Promise<void> {
  await AuthTokenModel.deleteMany({ ...principal, usedAt: null, ...(purpose && { purpose }) });
}

/** For a workspace that is erased. */
export async function deleteForOrganization(organizationId: string): Promise<void> {
  await AuthTokenModel.deleteMany({ principalType: 'customer', organizationId });
}
