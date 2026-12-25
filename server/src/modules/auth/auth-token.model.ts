import { model, Schema } from 'mongoose';

export const TOKEN_PURPOSES = ['verify_email', 'activate_customer', 'reset_password'] as const;
export type TokenPurpose = (typeof TOKEN_PURPOSES)[number];

/** A single-use link sent by email. Only its hash is stored. */
const authTokenSchema = new Schema(
  {
    purpose: { type: String, enum: TOKEN_PURPOSES, required: true },
    principalType: { type: String, enum: ['user', 'customer'], required: true },
    principalId: { type: Schema.Types.ObjectId, required: true },
    organizationId: {
      type: Schema.Types.ObjectId,
      required: function (this: { principalType: string }) {
        return this.principalType === 'customer';
      },
    },
    tokenHash: { type: String, required: true },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

authTokenSchema.index({ tokenHash: 1 }, { unique: true });
authTokenSchema.index({ principalType: 1, principalId: 1, purpose: 1 });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthTokenModel = model('AuthToken', authTokenSchema, 'authTokens');
