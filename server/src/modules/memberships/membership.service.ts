/**
 * Membership records for other modules. The rules for changing a member are in
 * member.service.ts, which needs teams and invitations and so cannot live here.
 */
export type { MembershipDocument } from './membership.model';
export {
  addTeam,
  claim,
  countByTeam,
  create,
  findActiveByUser,
  findByIds,
  findByUser,
  findMember,
  listMembers,
  listOwnActive,
  removeTeam,
  update,
} from './membership.repository';
