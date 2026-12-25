import mongoose from 'mongoose';
import { SessionModel, type RevokedReason, type SessionDocument } from './session.model';

export type Principal =
  | { principalType: 'user'; principalId: string }
  | { principalType: 'customer'; principalId: string; organizationId: string };

const ownedBy = (userId: string) => ({ principalType: 'user' as const, principalId: userId });

// trusted() tells sanitizeFilter that this operator comes from our code, not from input.
const active = () => ({
  revokedAt: null,
  expiresAt: mongoose.trusted({ $gt: new Date() }),
});

const revocation = (reason: RevokedReason) => ({
  $set: { revokedAt: new Date(), revokedReason: reason },
});

export interface NewSession {
  lastOrganizationId: string | null;
  tokenHash: string;
  userAgent: string | undefined;
  ip: string | undefined;
  rotatedAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  absoluteExpiresAt: Date;
}

export async function create(
  principal: Principal,
  toFields: (sessionId: string) => NewSession,
): Promise<string> {
  const session = new SessionModel(principal);
  session.set(toFields(session.id));
  await session.save();
  return session.id;
}

/** Staff only. Otherwise a customer's refresh token could be swapped for a staff token. */
export const findActive = (id: string): Promise<SessionDocument | null> =>
  SessionModel.findOne({ _id: id, principalType: 'user', ...active() }).exec();

export async function existsActive(id: string, principal: Principal): Promise<boolean> {
  return (await SessionModel.exists({ _id: id, ...principal, ...active() })) !== null;
}

export const listActive = (userId: string): Promise<SessionDocument[]> =>
  SessionModel.find({ ...ownedBy(userId), ...active() })
    .sort({ lastUsedAt: -1 })
    .exec();

/** Atomic: of two requests with the same token, only one can replace it. */
export async function replaceToken(
  id: string,
  currentHash: string,
  changes: { tokenHash: string; rotatedAt: Date; lastUsedAt: Date; expiresAt: Date },
): Promise<boolean> {
  const result = await SessionModel.updateOne(
    { _id: id, tokenHash: currentHash, ...active() },
    { $set: { ...changes, previousTokenHash: currentHash } },
  );
  return result.modifiedCount === 1;
}

export async function revoke(id: string, reason: RevokedReason): Promise<void> {
  await SessionModel.updateOne({ _id: id, revokedAt: null }, revocation(reason));
}

export async function revokeOwned(
  id: string,
  userId: string,
  reason: RevokedReason,
): Promise<boolean> {
  const result = await SessionModel.updateOne(
    { _id: id, ...ownedBy(userId), ...active() },
    revocation(reason),
  );
  return result.modifiedCount === 1;
}

export async function revokeAll(
  userId: string,
  reason: RevokedReason,
  exceptId?: string,
): Promise<void> {
  await SessionModel.updateMany(
    {
      ...ownedBy(userId),
      revokedAt: null,
      ...(exceptId && { _id: mongoose.trusted({ $ne: exceptId }) }),
    },
    revocation(reason),
  );
}

export async function setLastOrganization(id: string, organizationId: string): Promise<void> {
  await SessionModel.updateOne({ _id: id }, { $set: { lastOrganizationId: organizationId } });
}

/** Ended sessions count too: logging out should not forget where someone was working. */
export async function findLastOrganization(userId: string): Promise<string | undefined> {
  const session = await SessionModel.findOne({
    ...ownedBy(userId),
    lastOrganizationId: mongoose.trusted({ $ne: null }),
  })
    .sort({ lastUsedAt: -1 })
    .exec();
  return session?.lastOrganizationId?.toString();
}

/** For a workspace that is erased. */
export async function deleteForOrganization(organizationId: string): Promise<void> {
  await SessionModel.deleteMany({ principalType: 'customer', organizationId });
}
