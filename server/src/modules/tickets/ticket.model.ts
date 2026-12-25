import { MAX_TAGS, TICKET_PRIORITIES, TICKET_STATUSES } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { actorField } from '../../tenancy/history-fields';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';
import { slaTermsFields } from '../sla/sla-terms';

const clock = {
  type: new Schema(
    {
      targetMinutes: { type: Number, required: true },
      consumedMinutes: { type: Number, required: true },
      runningSince: { type: Date, default: null },
      warnAt: { type: Date, default: null },
      dueAt: { type: Date, default: null },
      warnedAt: { type: Date, default: null },
      breachedAt: { type: Date, default: null },
      metAt: { type: Date, default: null },
    },
    { _id: false },
  ),
  required: true,
} as const;

/** The rules for these fields are in sla-clock.ts. */
const slaSchema = new Schema(
  {
    policyId: { type: Schema.Types.ObjectId, required: true },
    // A copy, so that a change to the policy counts for new tickets only.
    policySnapshot: {
      type: new Schema(
        { name: { type: String, required: true }, ...slaTermsFields },
        { _id: false },
      ),
      required: true,
    },
    firstResponse: clock,
    resolution: clock,
    nextCheckAt: { type: Date, default: null },
    dueRank: { type: Number, default: null },
    escalatedAt: { type: Date, default: null },
  },
  { _id: false },
);

const ticketSchema = new Schema(
  {
    ...tenantField,
    number: { type: Number, required: true, immutable: true },
    subject: { type: String, required: true, minlength: 3, maxlength: 150 },
    description: { type: String, required: true, maxlength: 10_000 },
    customerId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    assignedTeamId: { type: Schema.Types.ObjectId, required: true },
    // A membership, not a user, so nobody from another organization can be assigned.
    assignedAgentId: { type: Schema.Types.ObjectId, default: null },
    categoryId: { type: Schema.Types.ObjectId, default: null },
    tagIds: {
      type: [Schema.Types.ObjectId],
      required: true,
      default: [],
      validate: (tagIds: unknown[]) => tagIds.length <= MAX_TAGS,
    },
    priority: { type: String, enum: TICKET_PRIORITIES, required: true, default: 'medium' },
    // Sorting the words would put "high" before "low" before "medium".
    priorityRank: { type: Number, required: true, min: 1, max: 4 },
    status: { type: String, enum: TICKET_STATUSES, required: true, default: 'open' },
    channel: { type: String, enum: ['portal', 'staff'], required: true, immutable: true },
    createdBy: actorField,
    // Public messages only, because customers may learn both.
    lastMessageAt: { type: Date, default: null },
    lastMessageBy: { type: String, enum: ['staff', 'customer', null], default: null },
    firstRespondedAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
    // Who gets the credit in reports, even if the ticket moves on later.
    resolvedAgentId: { type: Schema.Types.ObjectId, default: null },
    resolvedTeamId: { type: Schema.Types.ObjectId, default: null },
    metrics: {
      firstResponseMinutes: { type: Number, default: null },
      resolutionMinutes: { type: Number, default: null },
    },
    closedAt: { type: Date, default: null },
    // Only while the ticket is resolved. A job looks for it.
    autoCloseAt: { type: Date, default: null },
    reopenCount: { type: Number, required: true, default: 0 },
    // Empty for tickets from before SLA policies existed.
    sla: { type: slaSchema, default: null },
    // Raised on every change by a person, so a change made from an old copy is noticed.
    version: { type: Number, required: true, default: 1 },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

ticketSchema.index({ organizationId: 1, number: 1 }, { unique: true });
ticketSchema.index({ organizationId: 1, updatedAt: 1 });
ticketSchema.index({ organizationId: 1, status: 1, updatedAt: 1 });
ticketSchema.index({ organizationId: 1, assignedAgentId: 1, status: 1, updatedAt: 1 });
ticketSchema.index({ organizationId: 1, assignedTeamId: 1, status: 1, updatedAt: 1 });
ticketSchema.index({ organizationId: 1, customerId: 1, createdAt: 1 });
ticketSchema.index({ organizationId: 1, tagIds: 1 });
ticketSchema.index({ organizationId: 1, createdAt: 1 });
ticketSchema.index({ organizationId: 1, resolvedAt: 1 });
ticketSchema.index({ organizationId: 1, 'sla.dueRank': 1 });
// The organization comes first, so MongoDB itself refuses a text search without one.
// Language 'none' keeps every word as typed, because customers write in many languages.
ticketSchema.index(
  { organizationId: 1, subject: 'text', description: 'text' },
  { default_language: 'none' },
);
const onlyDates = (field: string) => ({
  partialFilterExpression: { [field]: { $type: 'date' as const } },
});
ticketSchema.index({ 'sla.nextCheckAt': 1 }, onlyDates('sla.nextCheckAt'));
ticketSchema.index({ autoCloseAt: 1 }, onlyDates('autoCloseAt'));
ticketSchema.index({ deletedAt: 1 }, onlyDates('deletedAt'));
ticketSchema.plugin(tenantGuard);

export type TicketFields = InferSchemaType<typeof ticketSchema>;
export type TicketDocument = HydratedDocument<TicketFields> & { createdAt: Date; updatedAt: Date };
export const TicketModel = model('Ticket', ticketSchema);
