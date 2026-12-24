import { z } from 'zod';
import {
  email,
  existingPassword,
  hasChanges,
  newPassword,
  NO_CHANGES,
  objectId,
  objectIds,
  oneTimeToken,
  personName,
  timezone,
} from './fields';
import type { Role } from './permissions';
import type { TeamRef } from './teams';

export const ORGANIZATION_STATUSES = ['active', 'suspended', 'pending_deletion'] as const;
export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[number];

export const MEMBER_STATUSES = ['active', 'suspended', 'removed'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export const INVITATION_STATUSES = ['pending', 'accepted', 'revoked'] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

/** Nobody is invited as an owner. Ownership is only ever transferred. */
export const INVITABLE_ROLES = ['admin', 'agent'] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

/** Invitation emails show this name to strangers, so it may not carry a web address. */
const workspaceName = z
  .string()
  .trim()
  .min(2, 'Enter at least 2 characters.')
  .max(80, 'Enter at most 80 characters.')
  .refine((value) => !/[\p{Cc}<>]|:\/\/|www\./iu.test(value), 'Use a name, not a web address.');

const slug = z
  .string()
  .min(3, 'Enter at least 3 characters.')
  .max(40, 'Enter at most 40 characters.')
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use a-z, 0-9 and single hyphens between them.');

/** Words that would confuse customers or clash with an address of our own. */
const RESERVED_SLUGS = new Set(
  (
    'about account admin api app assets auth billing blog contact dashboard deskora docs help ' +
    'invite legal login logout mail new null portal pricing privacy register root security ' +
    'settings signup static status support system team terms undefined workspaces www'
  ).split(' '),
);
export const isReservedSlug = (value: string) => RESERVED_SLUGS.has(value);

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 09:00.');
const endTime = z.union([time, z.literal('24:00')], 'Use a time such as 18:00.');

/** Times are HH:MM in 24-hour form, so comparing them as text also compares them as times. */
const businessHours = z
  .array(
    z
      .strictObject({
        // 1 is Monday and 7 is Sunday, as in ISO 8601.
        weekday: z.number().int().min(1).max(7),
        start: time,
        end: endTime,
      })
      .refine((period) => period.start < period.end, {
        path: ['end'],
        message: 'Must be after the start.',
      }),
  )
  .min(1, 'Add at least one working period.')
  .max(28, 'Add at most 28 working periods.')
  .transform((periods) =>
    periods.toSorted((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start)),
  )
  .refine(
    (periods) =>
      periods.every((period, index) => {
        const next = periods[index + 1];
        return !next || next.weekday !== period.weekday || period.end <= next.start;
      }),
    'Working periods on one day must not overlap.',
  );

export const createWorkspaceSchema = z.strictObject({ name: workspaceName, slug, timezone });
export const slugAvailabilitySchema = z.strictObject({ slug });
export const updateWorkspaceSchema = z
  .strictObject({
    name: workspaceName.optional(),
    timezone: timezone.optional(),
    settings: z
      .strictObject({
        adminsCanManageSla: z.boolean().optional(),
        portalEnabled: z.boolean().optional(),
        autoCloseDays: z.number().int().min(1).max(30).optional(),
      })
      .refine(hasChanges, NO_CHANGES)
      .optional(),
  })
  .refine(hasChanges, NO_CHANGES);
export const setBusinessHoursSchema = z.strictObject({ businessHours });
export const deleteWorkspaceSchema = z.strictObject({
  confirmSlug: z.string().max(40),
  password: existingPassword,
});
export const transferOwnershipSchema = z.strictObject({
  membershipId: objectId,
  password: existingPassword,
});

/** Query parameters arrive as text. */
const pageNumber = z.coerce.number().int().min(1).max(10_000).default(1);
const pageLimit = z.coerce.number().int().min(1).max(100).default(25);

export const listMembersSchema = z.strictObject({
  search: z.string().trim().min(1).max(100).optional(),
  role: z.enum(['owner', 'admin', 'agent']).optional(),
  teamId: objectId.optional(),
  status: z.enum(MEMBER_STATUSES).optional(),
  page: pageNumber,
  limit: pageLimit,
});
export const updateMemberSchema = z
  .strictObject({
    role: z.enum(INVITABLE_ROLES).optional(),
    teamIds: objectIds(50).optional(),
    status: z.enum(['active', 'suspended']).optional(),
  })
  .refine(hasChanges, NO_CHANGES);

export const listInvitationsSchema = z.strictObject({
  status: z.enum(INVITATION_STATUSES).optional(),
});
export const createInvitationSchema = z.strictObject({
  email,
  role: z.enum(INVITABLE_ROLES),
  teamIds: objectIds(50).optional(),
});
export const previewInvitationSchema = z.strictObject({ token: oneTimeToken });
export const acceptInvitationSchema = z.strictObject({
  token: oneTimeToken,
  /** Only for people who do not have an account yet. */
  name: personName.optional(),
  password: newPassword.optional(),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
export type SetBusinessHoursInput = z.infer<typeof setBusinessHoursSchema>;
export type BusinessHours = SetBusinessHoursInput['businessHours'];
export type DeleteWorkspaceInput = z.infer<typeof deleteWorkspaceSchema>;
export type TransferOwnershipInput = z.infer<typeof transferOwnershipSchema>;
export type ListMembersQuery = z.infer<typeof listMembersSchema>;
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type PreviewInvitationInput = z.infer<typeof previewInvitationSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  role: Role;
}

export interface Workspace extends WorkspaceSummary {
  timezone: string;
  defaultTeamId: string;
  businessHours: BusinessHours;
  settings: { adminsCanManageSla: boolean; portalEnabled: boolean; autoCloseDays: number };
  /** When a workspace that is pending deletion will be erased. */
  purgeAt: string | null;
  createdAt: string;
}

/** What agents see about their colleagues. */
export interface MemberCard {
  id: string;
  name: string;
  teams: TeamRef[];
}

export interface Member extends MemberCard {
  email: string;
  role: Role;
  status: MemberStatus;
  joinedAt: string;
}

export interface Invitation {
  id: string;
  email: string;
  role: InvitableRole;
  teamIds: string[];
  status: InvitationStatus;
  invitedBy: string;
  expiresAt: string;
  expired: boolean;
  createdAt: string;
}

export interface InvitationPreview {
  workspaceName: string;
  email: string;
  role: InvitableRole;
  accountExists: boolean;
}
