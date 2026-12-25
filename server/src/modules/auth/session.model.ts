import { randomBytes } from 'node:crypto';
import { model, Schema, Types, type HydratedDocument, type InferSchemaType } from 'mongoose';

export const REVOKED_REASONS = [
  'logout',
  'revoked_by_user',
  'password_changed',
  'password_reset',
  'token_reused',
  // A customer who was blocked or erased.
  'access_ended',
] as const;
export type RevokedReason = (typeof REVOKED_REASONS)[number];

/** One signed-in browser. Global, because staff can belong to several organizations. */
const sessionSchema = new Schema(
  {
    // Normal ObjectIds can be predicted from another one. A stranger who guessed a session
    // ID could send a fake old token for it and log that person out, so this is random.
    _id: { type: Schema.Types.ObjectId, default: () => new Types.ObjectId(randomBytes(12)) },
    // Staff log in as users. A customer belongs to one organization, so theirs names it.
    principalType: { type: String, enum: ['user', 'customer'], required: true },
    principalId: { type: Schema.Types.ObjectId, required: true },
    organizationId: {
      type: Schema.Types.ObjectId,
      required: function (this: { principalType: string }) {
        return this.principalType === 'customer';
      },
    },
    // The workspace opened last in this browser. The next login starts there.
    lastOrganizationId: { type: Schema.Types.ObjectId, default: null },
    tokenHash: { type: String, required: true },
    previousTokenHash: { type: String },
    rotatedAt: { type: Date, required: true },
    userAgent: { type: String, maxlength: 300 },
    ip: { type: String },
    lastUsedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    absoluteExpiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, enum: REVOKED_REASONS },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ previousTokenHash: 1 }, { sparse: true });
sessionSchema.index({ principalType: 1, principalId: 1, revokedAt: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type SessionDocument = HydratedDocument<InferSchemaType<typeof sessionSchema>> & {
  createdAt: Date;
};
export const SessionModel = model('Session', sessionSchema);
