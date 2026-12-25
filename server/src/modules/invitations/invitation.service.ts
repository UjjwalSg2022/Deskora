import type {
  AcceptInvitationInput,
  CreateInvitationInput,
  Invitation,
  InvitationPreview,
  InvitationStatus,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import type { Mailer } from '../../config/mailer';
import {
  requirePermission,
  type RequestOrigin,
  type TenantContext,
} from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import type { Background } from '../../utils/background';
import { isDuplicateKey } from '../../utils/mongo-errors';
import { hashPassword, refuseCommonPassword } from '../../utils/password';
import { createSecret, sha256 } from '../../utils/secrets';
import * as audit from '../audit-logs/audit-log.service';
import * as authTokens from '../auth/auth-token.service';
import { userPrincipal } from '../auth/principal';
import * as memberships from '../memberships/membership.service';
import * as organizations from '../organizations/organization.service';
import * as teams from '../teams/team-records.service';
import * as users from '../users/user.service';
import { createInvitationEmails } from './invitation.emails';
import type { InvitationDocument } from './invitation.model';
import * as repository from './invitation.repository';

const LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

const tokenInvalid = () =>
  new AppError('TOKEN_INVALID', 'This invitation has expired or was already used.');
const alreadyMember = () =>
  new AppError('ALREADY_MEMBER', 'This person is already a member of the workspace.');
const alreadyInvited = () =>
  new AppError('INVITATION_PENDING', 'This person already has an open invitation.');
const notPending = () =>
  new AppError('INVITATION_NOT_PENDING', 'This invitation was already accepted or revoked.');
const loginRequired = () =>
  new AppError('LOGIN_REQUIRED', 'This email already has an account. Log in to accept.');

const hasExpired = (invitation: InvitationDocument) => invitation.expiresAt.getTime() <= Date.now();

const toInvitation = (invitation: InvitationDocument): Invitation => ({
  id: invitation.id,
  email: invitation.email,
  role: invitation.role,
  teamIds: invitation.teamIds.map(String),
  status: invitation.status,
  invitedBy: invitation.invitedBy.toString(),
  expiresAt: invitation.expiresAt.toISOString(),
  expired: invitation.status === 'pending' && hasExpired(invitation),
  createdAt: invitation.createdAt.toISOString(),
});

const targetOf = (invitation: InvitationDocument) => ({
  type: 'invitation' as const,
  id: invitation.id,
  label: invitation.email,
});

function newLink() {
  const token = createSecret();
  return {
    token,
    link: { tokenHash: sha256(token), expiresAt: new Date(Date.now() + LIFETIME_MS) },
  };
}

/** Finds an invitation whose link still works, and the workspace it belongs to. */
async function openLink(token: string) {
  const invitation = await repository.findUsableByToken(sha256(token));
  const organization =
    invitation && (await organizations.findById(invitation.organizationId.toString()));
  if (!organization || organization.status !== 'active') throw tokenInvalid();
  return { invitation, organization };
}

export interface InvitationServiceDependencies {
  mailer: Mailer;
  background: Background;
  appUrl: string;
}

export type InvitationService = ReturnType<typeof createInvitationService>;

export function createInvitationService(dependencies: InvitationServiceDependencies) {
  const { mailer, background } = dependencies;
  const emails = createInvitationEmails(dependencies.appUrl);

  function sendLink(tenant: TenantContext, email: string, token: string): void {
    background.run('invitation email', async () => {
      const organization = await organizations.findById(tenant.organizationId);
      if (organization) await mailer.send(emails.invitation(email, organization.name, token));
    });
  }

  /** Finds a pending invitation that this person may resend or revoke. */
  async function findManageable(tenant: TenantContext, id: string): Promise<InvitationDocument> {
    const invitation = await repository.findById(tenant, id);
    if (!invitation) throw new AppError('NOT_FOUND', 'This invitation does not exist.');
    if (invitation.role === 'admin') requirePermission(tenant, 'members.manage_admins');
    if (invitation.status !== 'pending') throw notPending();
    return invitation;
  }

  return {
    async list(tenant: TenantContext, status?: InvitationStatus): Promise<Invitation[]> {
      return (await repository.list(tenant, status)).map(toInvitation);
    },

    async create(tenant: TenantContext, input: CreateInvitationInput): Promise<Invitation> {
      const { email, role } = input;
      if (role === 'admin') requirePermission(tenant, 'members.manage_admins');
      const user = await users.findByEmail(email);
      const teamIds = input.teamIds?.length ? input.teamIds : [tenant.defaultTeamId];
      const { token, link } = newLink();
      const fields = { role, teamIds, invitedBy: tenant.membershipId, ...link };

      try {
        const invitation = await runInTransaction(async () => {
          const membership = user && (await memberships.findByUser(tenant, user.id));
          if (membership && membership.status !== 'removed') throw alreadyMember();
          await teams.requireTeams(tenant, teamIds);

          const earlier = await repository.findPending(tenant, email);
          if (earlier && !hasExpired(earlier)) throw alreadyInvited();
          const saved = earlier
            ? await repository.updatePending(tenant, earlier, fields)
            : await repository.create(tenant, email, fields);
          if (!saved) throw alreadyInvited();
          await audit.record(tenant, {
            action: 'invitation.created',
            target: targetOf(saved),
            changes: audit.changesBetween({}, { role, teamIds }),
          });
          return saved;
        });
        sendLink(tenant, email, token);
        return toInvitation(invitation);
      } catch (error) {
        // Two people can invite the same address together. The unique index picks one.
        if (isDuplicateKey(error)) throw alreadyInvited();
        throw error;
      }
    },

    /** Sends a new link. The earlier one stops working. */
    async resend(tenant: TenantContext, id: string): Promise<Invitation> {
      const { token, link } = newLink();
      const invitation = await runInTransaction(async () => {
        const current = await findManageable(tenant, id);
        const updated = await repository.updatePending(tenant, current, link);
        if (!updated) throw notPending();
        await audit.record(tenant, { action: 'invitation.resent', target: targetOf(updated) });
        return updated;
      });
      sendLink(tenant, invitation.email, token);
      return toInvitation(invitation);
    },

    async revoke(tenant: TenantContext, id: string): Promise<void> {
      await runInTransaction(async () => {
        const current = await findManageable(tenant, id);
        const revoked = await repository.updatePending(tenant, current, { status: 'revoked' });
        if (!revoked) throw notPending();
        await audit.record(tenant, { action: 'invitation.revoked', target: targetOf(revoked) });
      });
    },

    async preview(token: string): Promise<InvitationPreview> {
      const { invitation, organization } = await openLink(token);
      return {
        workspaceName: organization.name,
        email: invitation.email,
        role: invitation.role,
        accountExists: await users.hasVerifiedAccount(invitation.email),
      };
    },

    /**
     * Opening the link proves that the person owns the email. That is enough to create an
     * account, but not to enter an existing one, so then they must be signed in.
     */
    async accept(
      { token, name, password }: AcceptInvitationInput,
      signedInUserId: string | undefined,
      origin: RequestOrigin,
    ): Promise<{ user: users.UserDocument; organizationId: string }> {
      const { invitation, organization } = await openLink(token);
      const { email } = invitation;

      let findOrCreateUser: () => Promise<users.UserDocument | null>;
      if (signedInUserId) {
        const user = await users.findById(signedInUserId);
        if (user?.email !== email) {
          throw new AppError('EMAIL_MISMATCH', `This invitation is for ${email}.`);
        }
        findOrCreateUser = () => Promise.resolve(user);
      } else {
        if (await users.hasVerifiedAccount(email)) throw loginRequired();
        if (!name || !password) {
          throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', [
            ...(name ? [] : [{ path: 'name', message: 'Enter your name.' }]),
            ...(password ? [] : [{ path: 'password', message: 'Choose a password.' }]),
          ]);
        }
        refuseCommonPassword(password, 'password');
        const passwordHash = await hashPassword(password);
        findOrCreateUser = () => users.registerVerified({ name, email, passwordHash });
      }

      const organizationId = organization.id;
      const tenant = { organizationId };
      try {
        const user = await runInTransaction(async () => {
          const accepted = await repository.updatePending(tenant, invitation, {
            status: 'accepted',
          });
          if (!accepted) throw tokenInvalid();
          const joining = await findOrCreateUser();
          if (!joining) throw loginRequired();
          const userId = joining.id;
          // Links from an earlier sign-up with this email must not work any more.
          if (!signedInUserId) await authTokens.cancelAll(userPrincipal(userId));

          const usable = await teams.keepUsable(tenant, invitation.teamIds.map(String));
          const teamIds = usable.length > 0 ? usable : [organization.defaultTeamId.toString()];
          const { role } = invitation;
          const earlier = await memberships.findByUser(tenant, userId);
          if (earlier && earlier.status !== 'removed') throw alreadyMember();
          const membership = earlier
            ? await memberships.update(tenant, earlier.id, {
                role,
                teamIds,
                status: 'active',
                joinedAt: new Date(),
                removedAt: null,
              })
            : await memberships.create(tenant, { userId, role, teamIds });
          if (!membership) throw tokenInvalid();

          const membershipId = membership.id;
          await audit.record(
            { organizationId, membershipId, origin },
            {
              action: 'member.joined',
              target: { type: 'member', id: membershipId, label: joining.name },
              changes: audit.changesBetween({}, { role, teamIds }),
            },
          );
          return joining;
        });
        return { user, organizationId };
      } catch (error) {
        // Someone signed up with this email, or accepted, a moment earlier.
        if (isDuplicateKey(error)) throw signedInUserId ? alreadyMember() : loginRequired();
        throw error;
      }
    },
  };
}
