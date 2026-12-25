import { SLA_HOURS_MODES, TICKET_PRIORITIES } from '@deskora/shared';
import { Schema } from 'mongoose';

const minutes = { type: Number, required: true, min: 5, max: 43_200 } as const;
const target = {
  type: new Schema({ firstResponseMinutes: minutes, resolutionMinutes: minutes }, { _id: false }),
  required: true,
} as const;
const [low, medium, high, urgent] = TICKET_PRIORITIES;

/** What a policy promises. Policies have these fields, and so has the copy on each ticket. */
export const slaTermsFields = {
  hoursMode: { type: String, enum: SLA_HOURS_MODES, required: true },
  targets: {
    type: new Schema(
      { [low]: target, [medium]: target, [high]: target, [urgent]: target },
      { _id: false },
    ),
    required: true,
  },
  escalation: {
    notifyTeamLead: { type: Boolean, required: true, default: true },
    notifyAdmins: { type: Boolean, required: true, default: true },
    raisePriority: { type: Boolean, required: true, default: false },
  },
} as const;
