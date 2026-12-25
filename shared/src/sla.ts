import { z } from 'zod';
import { hasChanges, NO_CHANGES } from './fields';
import { TICKET_PRIORITIES, type TicketPriority } from './tickets';

/** The two promises on every ticket. */
export const SLA_TARGETS = ['first_response', 'resolution'] as const;
export type SlaTarget = (typeof SLA_TARGETS)[number];

/** `business` counts the working hours of the workspace, `calendar` counts day and night. */
export const SLA_HOURS_MODES = ['business', 'calendar'] as const;
export type SlaHoursMode = (typeof SLA_HOURS_MODES)[number];

/** A warning comes when this part of the time is used. */
export const SLA_WARNING_SHARE = 0.8;

const minutes = z
  .number('Enter a time.')
  .int('Enter whole minutes.')
  .min(5, 'Allow at least 5 minutes.')
  .max(43_200, 'Allow at most 30 days (720 hours).');

const target = z
  .strictObject({ firstResponseMinutes: minutes, resolutionMinutes: minutes })
  .refine((value) => value.resolutionMinutes >= value.firstResponseMinutes, {
    path: ['resolutionMinutes'],
    message: 'Must not be shorter than the first response.',
  });
const targets = z.strictObject(
  Object.fromEntries(TICKET_PRIORITIES.map((priority) => [priority, target])) as Record<
    TicketPriority,
    typeof target
  >,
);
const escalation = z.strictObject({
  notifyTeamLead: z.boolean(),
  notifyAdmins: z.boolean(),
  /** One level up, once for each ticket. */
  raisePriority: z.boolean(),
});
const policyName = z
  .string()
  .trim()
  .min(2, 'Enter at least 2 characters.')
  .max(60, 'Enter at most 60 characters.');

export const createSlaPolicySchema = z.strictObject({
  name: policyName,
  hoursMode: z.enum(SLA_HOURS_MODES),
  targets,
  escalation,
});
export const updateSlaPolicySchema = createSlaPolicySchema.partial().refine(hasChanges, NO_CHANGES);

export type CreateSlaPolicyInput = z.infer<typeof createSlaPolicySchema>;
export type UpdateSlaPolicyInput = z.infer<typeof updateSlaPolicySchema>;
export type SlaTargets = CreateSlaPolicyInput['targets'];
export type SlaEscalation = CreateSlaPolicyInput['escalation'];

export interface SlaPolicy extends CreateSlaPolicyInput {
  id: string;
  isDefault: boolean;
}

/** One promise of one ticket. */
export interface SlaClock {
  targetMinutes: number;
  /** `paused` also means that the ticket ended before the promise was kept. */
  state: 'running' | 'paused' | 'met';
  /** Only while the clock runs. */
  warnAt: string | null;
  dueAt: string | null;
  metAt: string | null;
  /** The moment the promise was broken. It stays, also after a late answer. */
  breachedAt: string | null;
  /** What is left while the clock is paused. */
  remainingMinutes: number | null;
}

export interface TicketSla {
  policyName: string;
  hoursMode: SlaHoursMode;
  firstResponse: SlaClock;
  resolution: SlaClock;
}
