import type { UpdateProfileInput } from '@deskora/shared';
import { UserModel, type UserDocument } from './user.model';

export interface PendingUser {
  name: string;
  email: string;
  passwordHash: string;
  passwordChangedAt: Date;
  purgeAt: Date;
}

const ACTIVE = { status: 'active' } as const;

export const findById = (id: string): Promise<UserDocument | null> =>
  UserModel.findOne({ _id: id, ...ACTIVE }).exec();

export const findByEmail = (email: string): Promise<UserDocument | null> =>
  UserModel.findOne({ email, ...ACTIVE }).exec();

export const findByIdWithPassword = (id: string): Promise<UserDocument | null> =>
  UserModel.findOne({ _id: id, ...ACTIVE })
    .select('+passwordHash')
    .exec();

export const findByEmailWithPassword = (email: string): Promise<UserDocument | null> =>
  UserModel.findOne({ email, ...ACTIVE })
    .select('+passwordHash')
    .exec();

/**
 * Creates the account, or replaces one that was never verified. A verified account does
 * not match the filter, so the insert fails on the unique email index instead.
 */
export const saveUnverified = (
  user: PendingUser,
  { insert }: { insert: boolean },
): Promise<UserDocument | null> =>
  UserModel.findOneAndUpdate(
    { email: user.email, emailVerifiedAt: null },
    { $set: user },
    { upsert: insert, returnDocument: 'after', runValidators: true },
  ).exec();

/** With `passwordHash`, it matches only while the password is still that one. */
export const confirmEmail = (id: string, passwordHash?: string): Promise<UserDocument | null> =>
  UserModel.findOneAndUpdate(
    { _id: id, emailVerifiedAt: null, ...ACTIVE, ...(passwordHash && { passwordHash }) },
    { $set: { emailVerifiedAt: new Date() }, $unset: { purgeAt: 1 } },
    { returnDocument: 'after' },
  ).exec();

export const setPassword = (id: string, passwordHash: string): Promise<UserDocument | null> =>
  UserModel.findOneAndUpdate(
    { _id: id, ...ACTIVE },
    { $set: { passwordHash, passwordChangedAt: new Date() } },
    { returnDocument: 'after' },
  ).exec();

export const updateProfile = (
  id: string,
  changes: UpdateProfileInput,
): Promise<UserDocument | null> =>
  UserModel.findOneAndUpdate(
    { _id: id, ...ACTIVE },
    { $set: changes },
    { returnDocument: 'after', runValidators: true },
  ).exec();
