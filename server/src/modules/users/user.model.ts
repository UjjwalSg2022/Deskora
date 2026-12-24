import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

/** One login identity for a staff person, across all workspaces. Global, not tenant-owned. */
const userSchema = new Schema(
  {
    name: { type: String, required: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    // Never loaded unless a query asks for it with .select('+passwordHash').
    passwordHash: { type: String, required: true, select: false },
    passwordChangedAt: { type: Date, required: true },
    emailVerifiedAt: { type: Date, default: null },
    timezone: { type: String },
    status: { type: String, enum: ['active', 'disabled'], default: 'active', required: true },
    // Set only while the email is unverified. MongoDB deletes the account at this time.
    purgeAt: { type: Date },
  },
  { timestamps: true },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

export type UserDocument = HydratedDocument<InferSchemaType<typeof userSchema>>;
export const UserModel = model('User', userSchema);
