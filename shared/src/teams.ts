import { z } from 'zod';
import { hasChanges, NO_CHANGES, objectId, objectIds } from './fields';

/** Far above what one team needs. It only stops huge inputs. */
const membershipIds = objectIds(200);

const teamName = z
  .string()
  .trim()
  .min(2, 'Enter at least 2 characters.')
  .max(50, 'Enter at most 50 characters.');
const description = z.string().trim().max(200, 'Enter at most 200 characters.');

export const listTeamsSchema = z.strictObject({
  includeArchived: z.enum(['true', 'false']).default('false'),
});
export const createTeamSchema = z.strictObject({
  name: teamName,
  description: description.optional(),
  membershipIds: membershipIds.optional(),
  leadMembershipId: objectId.optional(),
});
export const updateTeamSchema = z
  .strictObject({
    name: teamName.optional(),
    description: description.optional(),
    /** Null removes the lead. */
    leadMembershipId: objectId.nullable().optional(),
  })
  .refine(hasChanges, NO_CHANGES);
export const setTeamMembersSchema = z.strictObject({ membershipIds });
export const archiveTeamSchema = z.strictObject({
  /** Takes over the unresolved tickets, and the categories that send tickets here. */
  moveTicketsToTeamId: objectId,
});

export type CreateTeamInput = z.infer<typeof createTeamSchema>;
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;
export type SetTeamMembersInput = z.infer<typeof setTeamMembersSchema>;

export type ArchiveTeamInput = z.infer<typeof archiveTeamSchema>;

export interface TeamRef {
  id: string;
  name: string;
}

export interface TeamSummary extends TeamRef {
  description: string | null;
  leadMembershipId: string | null;
  isDefault: boolean;
  archivedAt: string | null;
  memberCount: number;
}

export interface TeamDetail extends TeamSummary {
  members: { id: string; name: string }[];
}
