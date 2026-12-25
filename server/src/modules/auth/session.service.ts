import type { SessionSummary } from '@deskora/shared';
import { publish } from '../../events/domain-events';
import { AppError } from '../../utils/app-error';
import { isObjectId } from '../../utils/object-id';
import { createSecret, sha256 } from '../../utils/secrets';
import type { RevokedReason } from './session.model';
import * as repository from './session.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
const IDLE_LIFETIME_MS = 7 * DAY_MS;
const ABSOLUTE_LIFETIME_MS = 30 * DAY_MS;
/** Two tabs can refresh together. The slower one may still use the token just replaced. */
const REUSE_GRACE_MS = 10_000;

export interface ClientInfo {
  userAgent: string | undefined;
  ip: string | undefined;
}

export interface RefreshToken {
  value: string;
  expiresAt: Date;
}

export interface RotationResult {
  sessionId: string;
  userId: string;
  lastOrganizationId: string | null;
  /** Missing when a parallel request already replaced the token. */
  refreshToken?: RefreshToken;
}

/**
 * A refresh token is `sessionId.secret`. The ID lets even a very old token find its
 * session, which is how a stolen token is noticed.
 */
const createToken = (sessionId: string) => `${sessionId}.${createSecret()}`;

export function sessionIdOf(refreshToken: string | undefined): string | undefined {
  const id = refreshToken?.split('.')[0] ?? '';
  return isObjectId(id) ? id : undefined;
}

async function start(
  principal: repository.Principal,
  client: ClientInfo,
  lastOrganizationId: string | null,
): Promise<{ sessionId: string; refreshToken: RefreshToken }> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + IDLE_LIFETIME_MS);
  let value = '';
  const sessionId = await repository.create(principal, (id) => {
    value = createToken(id);
    return {
      lastOrganizationId,
      tokenHash: sha256(value),
      userAgent: client.userAgent?.slice(0, 300),
      ip: client.ip,
      rotatedAt: now,
      lastUsedAt: now,
      expiresAt,
      absoluteExpiresAt: new Date(now.getTime() + ABSOLUTE_LIFETIME_MS),
    };
  });
  return { sessionId, refreshToken: { value, expiresAt } };
}

export async function create(
  userId: string,
  client: ClientInfo,
  lastOrganizationId: string | null,
): Promise<Required<RotationResult>> {
  const user = { principalType: 'user' as const, principalId: userId };
  return { userId, lastOrganizationId, ...(await start(user, client, lastOrganizationId)) };
}

interface CustomerInOrganization {
  customerId: string;
  organizationId: string;
}
const customerPrincipal = ({ customerId, organizationId }: CustomerInOrganization) => ({
  principalType: 'customer' as const,
  principalId: customerId,
  organizationId,
});

/** The portal login of Phase 8 calls this. No route does yet. */
export const createForCustomer = (customer: CustomerInOrganization, client: ClientInfo) =>
  start(customerPrincipal(customer), client, null);

/** Swaps the refresh token for a new one, or ends the session if an old one comes back. */
export async function rotate(token: string | undefined): Promise<RotationResult> {
  const invalid = new AppError('REFRESH_INVALID', 'Your session has ended. Please log in again.');
  const sessionId = sessionIdOf(token);
  if (!token || !sessionId) throw invalid;

  const session = await repository.findActive(sessionId);
  if (!session) throw invalid;

  const hash = sha256(token);
  const now = new Date();
  const owner = {
    sessionId,
    userId: session.principalId.toString(),
    lastOrganizationId: session.lastOrganizationId?.toString() ?? null,
  };
  const value = createToken(sessionId);
  const expiresAt = new Date(
    Math.min(now.getTime() + IDLE_LIFETIME_MS, session.absoluteExpiresAt.getTime()),
  );
  const replaced = await repository.replaceToken(sessionId, hash, {
    tokenHash: sha256(value),
    rotatedAt: now,
    lastUsedAt: now,
    expiresAt,
  });
  if (replaced) return { ...owner, refreshToken: { value, expiresAt } };

  // Read again: a parallel request may have replaced the token a moment ago.
  const latest = await repository.findActive(sessionId);
  if (!latest) throw invalid;
  const isRecent = now.getTime() - latest.rotatedAt.getTime() <= REUSE_GRACE_MS;
  if (latest.previousTokenHash === hash && isRecent) return owner;

  await repository.revoke(sessionId, 'token_reused');
  publish('sessions.ended', { sessionId });
  throw new AppError(
    'REFRESH_REUSED',
    'We ended this session because an old sign-in key was used again. Please log in.',
  );
}

export const isActive = (sessionId: string, userId: string) =>
  repository.existsActive(sessionId, { principalType: 'user', principalId: userId });
export const isActiveForCustomer = (sessionId: string, customer: CustomerInOrganization) =>
  repository.existsActive(sessionId, customerPrincipal(customer));
export const rememberWorkspace = repository.setLastOrganization;
export const lastWorkspaceOf = repository.findLastOrganization;

/** Never fails, so logging out always works. A wrong secret ends nothing. */
export async function endByToken(token: string | undefined): Promise<void> {
  const sessionId = sessionIdOf(token);
  if (!token || !sessionId) return;
  const session = await repository.findActive(sessionId);
  const hash = sha256(token);
  if (session && (session.tokenHash === hash || session.previousTokenHash === hash)) {
    await repository.revoke(sessionId, 'logout');
    publish('sessions.ended', { sessionId });
  }
}

export async function list(userId: string, currentId: string): Promise<SessionSummary[]> {
  const sessions = await repository.listActive(userId);
  return sessions.map((session) => ({
    id: session.id,
    userAgent: session.userAgent ?? null,
    ip: session.ip ?? null,
    createdAt: session.createdAt.toISOString(),
    lastUsedAt: session.lastUsedAt.toISOString(),
    current: session.id === currentId,
  }));
}

export async function endOne(sessionId: string, userId: string): Promise<void> {
  const ended =
    isObjectId(sessionId) && (await repository.revokeOwned(sessionId, userId, 'revoked_by_user'));
  if (!ended) throw new AppError('NOT_FOUND', 'This session does not exist.');
  publish('sessions.ended', { sessionId });
}

export async function endAll(userId: string, reason: RevokedReason): Promise<void> {
  await repository.revokeAll(userId, reason);
  publish('sessions.ended', { userId });
}

export async function endOthers(
  userId: string,
  currentId: string,
  reason: RevokedReason,
): Promise<void> {
  await repository.revokeAll(userId, reason, currentId);
  publish('sessions.ended', { userId, exceptSessionId: currentId });
}

export { deleteForOrganization } from './session.repository';
