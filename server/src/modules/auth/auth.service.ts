import type {
  ChangePasswordInput,
  CurrentUser,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  SignInResult,
  SwitchWorkspaceResult,
  UpdateProfileInput,
  UserProfile,
  VerifyEmailInput,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import type { Mailer } from '../../config/mailer';
import { AppError } from '../../utils/app-error';
import type { Background } from '../../utils/background';
import { hashPassword, refuseCommonPassword } from '../../utils/password';
import * as access from '../organizations/workspace-access.service';
import * as users from '../users/user.service';
import type { AccessTokens } from './access-token';
import { createAuthEmails } from './auth.emails';
import * as authTokens from './auth-token.service';
import { STAFF, userPrincipal } from './principal';
import * as sessions from './session.service';

export interface AuthServiceDependencies {
  accessTokens: AccessTokens;
  mailer: Mailer;
  background: Background;
  appUrl: string;
}

export interface SignedIn {
  result: SignInResult;
  refreshToken: sessions.RefreshToken;
}

interface Caller {
  userId: string;
  sessionId: string;
}

export type AuthService = ReturnType<typeof createAuthService>;

const invalidCredentials = (message: string) => new AppError('INVALID_CREDENTIALS', message);
const unauthenticated = () => new AppError('UNAUTHENTICATED', 'Please log in to continue.');

export function createAuthService(dependencies: AuthServiceDependencies) {
  const { accessTokens, mailer, background } = dependencies;
  const emails = createAuthEmails(dependencies.appUrl);

  /** Opens the given workspace, or else the one this person used last. */
  async function signIn(
    user: users.UserDocument,
    client: sessions.ClientInfo,
    organizationId?: string,
  ): Promise<SignedIn> {
    const userId = user.id;
    const workspaces = await access.listOwn(userId);
    const wanted = organizationId ?? (await sessions.lastWorkspaceOf(userId));
    const activeWorkspaceId = access.chooseDefault(workspaces, wanted);
    const { sessionId, refreshToken } = await sessions.create(userId, client, activeWorkspaceId);
    const accessToken = await accessTokens.sign({
      userId,
      sessionId,
      organizationId: activeWorkspaceId,
    });
    return {
      result: { accessToken, user: users.toProfile(user), workspaces, activeWorkspaceId },
      refreshToken,
    };
  }

  /** Gives a running session a token for another workspace. 404 if the person is not in it. */
  async function openWorkspace({ userId, sessionId }: Caller, organizationId: string) {
    const workspaces = await access.listOwn(userId);
    if (!workspaces.some((workspace) => workspace.id === organizationId)) {
      throw new AppError('NOT_FOUND', 'This workspace does not exist.');
    }
    await sessions.rememberWorkspace(sessionId, organizationId);
    const accessToken = await accessTokens.sign({ userId, sessionId, organizationId });
    return { accessToken, workspaces, activeWorkspaceId: organizationId };
  }

  async function profileOf(userId: string): Promise<UserProfile> {
    const user = await users.findById(userId);
    if (!user) throw unauthenticated();
    return users.toProfile(user);
  }

  async function sendVerification(user: users.UserDocument): Promise<void> {
    const token = await authTokens.issue(userPrincipal(user.id), 'verify_email');
    await mailer.send(emails.verifyEmail(user.email, token));
  }

  const sendPasswordChanged = (email: string) =>
    background.run('password changed email', () => mailer.send(emails.passwordChanged(email)));

  return {
    /** Behaves the same whether or not the email has an account. The email tells the owner. */
    async register({ name, email, password }: RegisterInput): Promise<void> {
      refuseCommonPassword(password, 'password');
      const passwordHash = await hashPassword(password);
      const user = await users.registerUnverified({ name, email, passwordHash });
      background.run('registration email', () =>
        user ? sendVerification(user) : mailer.send(emails.accountExists(email)),
      );
    },

    /**
     * Needs the password as well as the link. Otherwise a stranger could register your
     * email with their password and wait for you to click.
     */
    async verifyEmail(
      { token, password }: VerifyEmailInput,
      client: sessions.ClientInfo,
    ): Promise<SignedIn> {
      const userId = await authTokens.peek(STAFF, 'verify_email', token);
      const user = await users.checkPasswordById(userId, password);
      if (!user) throw invalidCredentials('This is not the password you signed up with.');

      const verified = await runInTransaction(async () => {
        await authTokens.consume(STAFF, 'verify_email', token);
        // The hash stops a sign-up that replaced the password after we checked it.
        return users.confirmEmail(userId, user.passwordHash);
      });
      if (!verified) {
        throw new AppError('TOKEN_INVALID', 'This link no longer works. Request a new one.');
      }
      return signIn(verified, client);
    },

    /** The lookup runs after the response, so its duration reveals nothing. */
    resendVerification(email: string): void {
      background.run('verification email', async () => {
        const user = await users.findByEmail(email);
        if (user && !user.emailVerifiedAt) await sendVerification(user);
      });
    },

    async login({ email, password }: LoginInput, client: sessions.ClientInfo): Promise<SignedIn> {
      const user = await users.checkPasswordByEmail(email, password);
      if (!user) throw invalidCredentials('The email or password is incorrect.');
      // Only after a correct password, so this answer does not reveal who has an account.
      if (!user.emailVerifiedAt) {
        throw new AppError('EMAIL_NOT_VERIFIED', 'Confirm your email before you log in.');
      }
      return signIn(user, client);
    },

    /**
     * Each browser tab names the workspace it shows. A tab whose workspace is no longer
     * available gets none, instead of quietly moving to a different company's data.
     */
    async refresh(token: string | undefined, requested: string | undefined) {
      const rotated = await sessions.rotate(STAFF, token);
      const { sessionId, principalId: userId, lastOrganizationId, refreshToken } = rotated;
      const workspaces = await access.listOwn(userId);
      const activeWorkspaceId = requested
        ? access.findOwn(workspaces, requested)
        : access.chooseDefault(workspaces, lastOrganizationId);
      const accessToken = await accessTokens.sign({
        userId,
        sessionId,
        organizationId: activeWorkspaceId,
      });
      return { accessToken, activeWorkspaceId, refreshToken };
    },

    signIn,

    async switchWorkspace(caller: Caller, organizationId: string): Promise<SwitchWorkspaceResult> {
      const { accessToken, activeWorkspaceId } = await openWorkspace(caller, organizationId);
      return { accessToken, activeWorkspaceId };
    },

    /** For someone who joined a workspace while already signed in. */
    async continueIn(caller: Caller, organizationId: string): Promise<SignInResult> {
      const opened = await openWorkspace(caller, organizationId);
      return { ...opened, user: await profileOf(caller.userId) };
    },

    logout: (token: string | undefined) => sessions.endByToken(STAFF, token),

    forgotPassword(email: string): void {
      background.run('password reset email', async () => {
        const user = await users.findByEmail(email);
        if (!user) return;
        const token = await authTokens.issue(userPrincipal(user.id), 'reset_password');
        await mailer.send(emails.resetPassword(email, token));
      });
    },

    /** Returns the account's email. The link also proves ownership, so it verifies the email. */
    async resetPassword({ token, password }: ResetPasswordInput): Promise<string> {
      refuseCommonPassword(password, 'password');
      const passwordHash = await hashPassword(password);
      const user = await runInTransaction(async () => {
        const userId = await authTokens.consume(STAFF, 'reset_password', token);
        const updated = await users.setPassword(userId, passwordHash);
        if (!updated) throw new AppError('TOKEN_INVALID', 'This link no longer works.');
        if (!updated.emailVerifiedAt) await users.confirmEmail(userId);
        await authTokens.cancelAll(userPrincipal(userId));
        await sessions.endAll(userPrincipal(userId), 'password_reset');
        return updated;
      });
      sendPasswordChanged(user.email);
      return user.email;
    },

    async changePassword(
      { userId, sessionId }: Caller,
      { currentPassword, newPassword }: ChangePasswordInput,
    ): Promise<void> {
      const user = await users.checkPasswordById(userId, currentPassword);
      if (!user) throw invalidCredentials('The current password is incorrect.');
      refuseCommonPassword(newPassword, 'newPassword');
      const passwordHash = await hashPassword(newPassword);
      await runInTransaction(async () => {
        await users.setPassword(userId, passwordHash);
        await authTokens.cancelAll(userPrincipal(userId));
        await sessions.endOthers(userPrincipal(userId), sessionId, 'password_changed');
      });
      sendPasswordChanged(user.email);
    },

    async getCurrentUser(userId: string, organizationId: string | null): Promise<CurrentUser> {
      const [user, workspaces, permissions] = await Promise.all([
        profileOf(userId),
        access.listOwn(userId),
        access.listPermissions(userId, organizationId),
      ]);
      return {
        user,
        workspaces,
        activeWorkspaceId: access.findOwn(workspaces, organizationId),
        permissions,
      };
    },

    async updateProfile(userId: string, changes: UpdateProfileInput): Promise<UserProfile> {
      const user = await users.updateProfile(userId, changes);
      if (!user) throw unauthenticated();
      return users.toProfile(user);
    },
  };
}
