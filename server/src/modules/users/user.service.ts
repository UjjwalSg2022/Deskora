import type { UserProfile } from '@deskora/shared';
import { isDuplicateKey } from '../../utils/mongo-errors';
import { verifyPassword } from '../../utils/password';
import type { UserDocument } from './user.model';
import * as repository from './user.repository';

export type { UserDocument } from './user.model';
export {
  confirmEmail,
  findByEmail,
  findById,
  findNames,
  hasVerifiedAccount,
  searchPage,
  setPassword,
  updateProfile,
} from './user.repository';

const UNVERIFIED_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

/** The fields a person may see about themselves. */
export const toProfile = (user: UserDocument): UserProfile => ({
  id: user.id,
  name: user.name,
  email: user.email,
  timezone: user.timezone ?? null,
});

/**
 * Returns null if a verified account already uses the email. An unverified one is
 * replaced: nobody has proved that they own that address, so the latest sign-up counts.
 */
export async function registerUnverified(input: {
  name: string;
  email: string;
  passwordHash: string;
}): Promise<UserDocument | null> {
  const now = Date.now();
  const user = {
    ...input,
    passwordChangedAt: new Date(now),
    purgeAt: new Date(now + UNVERIFIED_LIFETIME_MS),
  };
  try {
    return await repository.saveUnverified(user, { insert: true });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    // Either the account is verified, or another sign-up was saved a moment ago.
    return repository.saveUnverified(user, { insert: false });
  }
}

/**
 * For someone who opened a link sent to this email, which proves that it is theirs.
 * Returns null if a verified account already uses it.
 */
export async function registerVerified(input: {
  name: string;
  email: string;
  passwordHash: string;
}): Promise<UserDocument | null> {
  if (await repository.hasVerifiedAccount(input.email)) return null;
  return repository.saveVerified({ ...input, passwordChangedAt: new Date() });
}

export async function checkPasswordByEmail(
  email: string,
  password: string,
): Promise<UserDocument | null> {
  const user = await repository.findByEmailWithPassword(email);
  return (await verifyPassword(user?.passwordHash, password)) ? user : null;
}

export async function checkPasswordById(
  id: string,
  password: string,
): Promise<UserDocument | null> {
  const user = await repository.findByIdWithPassword(id);
  return (await verifyPassword(user?.passwordHash, password)) ? user : null;
}
