import mongoose from 'mongoose';
import { AuthTokenModel, type TokenPurpose } from './auth-token.model';

const ownedBy = (userId: string) => ({ principalType: 'user' as const, principalId: userId });

const usable = (purpose: TokenPurpose, tokenHash: string) => ({
  purpose,
  tokenHash,
  usedAt: null,
  expiresAt: mongoose.trusted({ $gt: new Date() }),
});

export async function create(fields: {
  userId: string;
  purpose: TokenPurpose;
  tokenHash: string;
  expiresAt: Date;
}): Promise<void> {
  const { userId, ...rest } = fields;
  await AuthTokenModel.create({ ...ownedBy(userId), ...rest });
}

export async function findUserId(purpose: TokenPurpose, tokenHash: string) {
  const token = await AuthTokenModel.findOne(usable(purpose, tokenHash)).exec();
  return token?.principalId.toString();
}

/** Atomic, so a link opened twice at the same moment still works only once. */
export async function markUsed(purpose: TokenPurpose, tokenHash: string) {
  const token = await AuthTokenModel.findOneAndUpdate(usable(purpose, tokenHash), {
    $set: { usedAt: new Date() },
  }).exec();
  return token?.principalId.toString();
}

export async function deleteUnused(userId: string, purpose?: TokenPurpose): Promise<void> {
  await AuthTokenModel.deleteMany({
    ...ownedBy(userId),
    usedAt: null,
    ...(purpose && { purpose }),
  });
}
