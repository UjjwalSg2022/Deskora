import { model, Schema } from 'mongoose';
import { actorField } from '../../tenancy/history-fields';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** How far one person has read one ticket. */
const ticketReadSchema = new Schema({
  ...tenantField,
  ticketId: { type: Schema.Types.ObjectId, required: true },
  reader: actorField,
  lastReadAt: { type: Date, required: true },
});

ticketReadSchema.index(
  { organizationId: 1, ticketId: 1, 'reader.kind': 1, 'reader.id': 1 },
  { unique: true },
);
ticketReadSchema.index({ organizationId: 1, 'reader.id': 1 });
ticketReadSchema.plugin(tenantGuard);

export const TicketReadModel = model('TicketRead', ticketReadSchema, 'ticketReads');
