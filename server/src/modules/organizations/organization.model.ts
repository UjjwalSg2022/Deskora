import { ORGANIZATION_STATUSES, type BusinessHours } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';

const DEFAULT_BUSINESS_HOURS: BusinessHours = [1, 2, 3, 4, 5].map((weekday) => ({
  weekday,
  start: '09:00',
  end: '18:00',
}));

/** The tenant itself. Global: its own _id is the organizationId of everything it owns. */
const organizationSchema = new Schema(
  {
    name: { type: String, required: true, minlength: 2, maxlength: 80 },
    slug: { type: String, required: true, immutable: true, minlength: 3, maxlength: 40 },
    timezone: { type: String, required: true },
    status: { type: String, enum: ORGANIZATION_STATUSES, default: 'active', required: true },
    purgeAt: { type: Date, default: null },
    // Erasing has begun, so the workspace can no longer be restored or opened.
    purgeStartedAt: { type: Date, default: null },
    defaultTeamId: { type: Schema.Types.ObjectId, required: true },
    businessHours: {
      type: [
        new Schema(
          {
            weekday: { type: Number, required: true, min: 1, max: 7 },
            start: { type: String, required: true },
            end: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      required: true,
      default: DEFAULT_BUSINESS_HOURS,
    },
    settings: {
      adminsCanManageSla: { type: Boolean, required: true, default: true },
      portalEnabled: { type: Boolean, required: true, default: true },
      autoCloseDays: { type: Number, required: true, min: 1, max: 30, default: 7 },
    },
  },
  { timestamps: true },
);

organizationSchema.index({ slug: 1 }, { unique: true });
organizationSchema.index(
  { purgeAt: 1 },
  { partialFilterExpression: { purgeAt: { $type: 'date' } } },
);

export type OrganizationDocument = HydratedDocument<InferSchemaType<typeof organizationSchema>> & {
  createdAt: Date;
};
export const OrganizationModel = model('Organization', organizationSchema);
