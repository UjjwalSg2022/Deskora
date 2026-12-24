import type { UpdateProfileInput } from '@deskora/shared';
import mongoose from 'mongoose';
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

export async function hasVerifiedAccount(email: string): Promise<boolean> {
  const filter = { email, emailVerifiedAt: mongoose.trusted({ $ne: null }) };
  return (await UserModel.exists(filter)) !== null;
}

/** Creates a verified account, or takes over a sign-up that was never verified. */
export const saveVerified = (user: Omit<PendingUser, 'purgeAt'>): Promise<UserDocument | null> =>
  UserModel.findOneAndUpdate(
    { email: user.email, emailVerifiedAt: null },
    { $set: { ...user, emailVerifiedAt: new Date() }, $unset: { purgeAt: 1 } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  ).exec();

const anyOf = (ids: string[]) => mongoose.trusted({ $in: ids });

export async function findNames(ids: string[]): Promise<Map<string, string>> {
  const users = await UserModel.find({ _id: anyOf(ids) }).select('name');
  return new Map(users.map((user) => [user.id, user.name]));
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One page of the given people, by name. An empty `search` matches everyone. */
export async function searchPage(
  ids: string[],
  options: { search: string; includeEmail: boolean; page: number; limit: number },
): Promise<{ users: UserDocument[]; total: number }> {
  // Escaped, so the text is matched as it was typed and cannot be a slow pattern.
  const matches = mongoose.trusted({ $regex: escapeRegex(options.search), $options: 'i' });
  const filter = {
    _id: anyOf(ids),
    ...(options.search && {
      $or: [{ name: matches }, ...(options.includeEmail ? [{ email: matches }] : [])],
    }),
  };
  const [users, total] = await Promise.all([
    UserModel.find(filter)
      .collation({ locale: 'en', strength: 2 })
      .sort({ name: 1, _id: 1 })
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .exec(),
    UserModel.countDocuments(filter),
  ]);
  return { users, total };
}
