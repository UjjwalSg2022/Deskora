/** Accounts of customers. The same ideas as in auth.service.ts, but for one organization. */
import type {
  ChangePasswordInput,
  LoginInput,
  PortalRegisterInput,
  PortalSignInResult,
  ResetPasswordInput,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import type { Mailer } from '../../config/mailer';
import type { SignedInCustomer } from '../../tenancy/customer-context';
import type { PortalContext } from '../../tenancy/portal-context';
import { AppError } from '../../utils/app-error';
import type { Background } from '../../utils/background';
import { hashPassword, refuseCommonPassword } from '../../utils/password';
import type { PortalTokens } from '../auth/access-token';
import * as authTokens from '../auth/auth-token.service';
import { customerPrincipal, customersOf } from '../auth/principal';
import * as sessions from '../auth/session.service';
import * as accounts from '../customers/customer-account.service';
import { findPortalOf, open } from './portal-access.service';
import { createPortalEmails } from './portal.emails';

export interface PortalAuthDependencies {
  portalTokens: PortalTokens;
  mailer: Mailer;
  background: Background;
  appUrl: string;
}

export interface SignedIn {
  result: PortalSignInResult;
  refreshToken: sessions.RefreshToken;
}

export type PortalAuthService = ReturnType<typeof createPortalAuthService>;

export function createPortalAuthService(dependencies: PortalAuthDependencies) {
  const { portalTokens, mailer, background } = dependencies;
  const emails = createPortalEmails(dependencies.appUrl);

  async function signIn(
    { organizationId }: PortalContext,
    customer: accounts.Account['customer'],
    client: sessions.ClientInfo,
  ): Promise<SignedIn> {
    const owner = { organizationId, customerId: customer.id };
    const { sessionId, refreshToken } = await sessions.createForCustomer(owner, client);
    await accounts.noteVisit({ organizationId }, customer.id);
    return {
      result: {
        accessToken: await portalTokens.sign({ ...owner, sessionId }),
        customer: accounts.toProfile(customer),
      },
      refreshToken,
    };
  }

  /** The email goes to the owner of the address, so only they learn what the answer was. */
  async function sendWayIn(
    portal: PortalContext,
    account: accounts.Account,
    hasForgotten: boolean,
  ) {
    const { customer, hasPassword } = account;
    const principal = customerPrincipal(portal.organizationId, customer.id);
    if (!hasPassword) {
      const token = await authTokens.issue(principal, 'activate_customer');
      await mailer.send(emails.activate(portal, customer.email, token));
    } else if (hasForgotten) {
      const token = await authTokens.issue(principal, 'reset_password');
      await mailer.send(emails.resetPassword(portal, customer.email, token));
    } else {
      await mailer.send(emails.accountExists(portal, customer.email));
    }
  }

  /** Uses up the link, saves the password and cancels every other link. */
  async function choosePassword(
    { organizationId }: PortalContext,
    purpose: 'activate_customer' | 'reset_password',
    { token, password }: ResetPasswordInput,
  ): Promise<accounts.Account['customer']> {
    refuseCommonPassword(password, 'password');
    const passwordHash = await hashPassword(password);
    return runInTransaction(async () => {
      const customerId = await authTokens.consume(customersOf(organizationId), purpose, token);
      const customer = await accounts.setPassword({ organizationId }, customerId, passwordHash);
      if (!customer) throw new AppError('TOKEN_INVALID', 'This link no longer works.');
      const principal = customerPrincipal(organizationId, customerId);
      await authTokens.cancelAll(principal);
      await sessions.endAll(principal, 'password_reset');
      return customer;
    });
  }

  const sendPasswordChanged = (portal: PortalContext, email: string) =>
    background.run('password changed email', () =>
      mailer.send(emails.passwordChanged(portal, email)),
    );

  return {
    /** All of it runs after the answer, so neither the answer nor its duration says anything. */
    register(portal: PortalContext, input: PortalRegisterInput): void {
      background.run('portal registration', async () => {
        const account = await accounts.findOrRegister(portal, input);
        if (account) await sendWayIn(portal, account, false);
      });
    },

    forgotPassword(portal: PortalContext, email: string): void {
      background.run('portal password email', async () => {
        const account = await accounts.findAccount(portal, email);
        if (account) await sendWayIn(portal, account, true);
      });
    },

    async activate(
      portal: PortalContext,
      input: ResetPasswordInput,
      client: sessions.ClientInfo,
    ): Promise<SignedIn> {
      return signIn(portal, await choosePassword(portal, 'activate_customer', input), client);
    },

    /** Returns the email of the account. */
    async resetPassword(portal: PortalContext, input: ResetPasswordInput): Promise<string> {
      const { email } = await choosePassword(portal, 'reset_password', input);
      sendPasswordChanged(portal, email);
      return email;
    },

    async login(
      portal: PortalContext,
      { email, password }: LoginInput,
      client: sessions.ClientInfo,
    ): Promise<SignedIn> {
      const customer = await accounts.checkPassword(portal, { email }, password);
      if (!customer) {
        throw new AppError('INVALID_CREDENTIALS', 'The email or password is incorrect.');
      }
      // Only after a correct password, so this answer does not reveal who has an account.
      if (customer.status !== 'active') {
        throw new AppError('ACCOUNT_BLOCKED', `${portal.name} has blocked this account.`);
      }
      return signIn(portal, customer, client);
    },

    async refresh({ organizationId, slug }: PortalContext, token: string | undefined) {
      const rotated = await sessions.rotate(customersOf(organizationId), token);
      const { sessionId, principalId: customerId, refreshToken } = rotated;
      if (!(await open({ organizationId, customerId }, slug))) {
        throw new AppError('REFRESH_INVALID', 'Your session has ended. Please log in again.');
      }
      await accounts.noteVisit({ organizationId }, customerId);
      const accessToken = await portalTokens.sign({ organizationId, customerId, sessionId });
      return { accessToken, refreshToken };
    },

    logout: ({ organizationId }: PortalContext, token: string | undefined) =>
      sessions.endByToken(customersOf(organizationId), token),

    async changePassword(
      { organizationId, customerId, sessionId }: SignedInCustomer,
      { currentPassword, newPassword }: ChangePasswordInput,
    ): Promise<void> {
      const tenant = { organizationId };
      const customer = await accounts.checkPassword(tenant, { id: customerId }, currentPassword);
      if (!customer) {
        throw new AppError('INVALID_CREDENTIALS', 'The current password is incorrect.');
      }
      refuseCommonPassword(newPassword, 'newPassword');
      const passwordHash = await hashPassword(newPassword);
      const principal = customerPrincipal(organizationId, customerId);
      await runInTransaction(async () => {
        await accounts.setPassword(tenant, customerId, passwordHash);
        await authTokens.cancelAll(principal);
        await sessions.endOthers(principal, sessionId, 'password_changed');
      });
      const portal = await findPortalOf(organizationId);
      if (portal) sendPasswordChanged(portal, customer.email);
    },
  };
}
