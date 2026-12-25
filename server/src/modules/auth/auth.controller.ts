import type {
  ApiSuccess,
  ChangePasswordInput,
  CurrentUser,
  EmailOnlyInput,
  LoginInput,
  RefreshInput,
  RefreshResult,
  RegisterInput,
  ResetPasswordInput,
  SessionSummary,
  SignInResult,
  SwitchWorkspaceInput,
  SwitchWorkspaceResult,
  UpdateProfileInput,
  UserProfile,
  VerifyEmailInput,
} from '@deskora/shared';
import type { Request, RequestHandler, Response } from 'express';
import { authOf } from '../../middlewares/authenticate';
import { AppError } from '../../utils/app-error';
import type { AuthService, SignedIn } from './auth.service';
import { userPrincipal } from './principal';
import type { RefreshCookie } from './refresh-cookie';
import * as sessions from './session.service';

type Body<T> = RequestHandler<Record<string, string>, unknown, T>;

export interface AuthControllerDependencies {
  service: AuthService;
  cookie: RefreshCookie;
  /** Called after a password reset, so earlier failed logins no longer block the person. */
  forgetFailedLogins: (req: Request, email: string) => void;
}

export const clientOf = (req: Pick<Request, 'get' | 'ip'>): sessions.ClientInfo => ({
  userAgent: req.get('User-Agent'),
  ip: req.ip,
});

export function createAuthController(dependencies: AuthControllerDependencies) {
  const { service, cookie, forgetFailedLogins } = dependencies;

  function sendSignedIn(res: Response, { result, refreshToken }: SignedIn): void {
    cookie.set(res, refreshToken);
    res.json({ data: result } satisfies ApiSuccess<SignInResult>);
  }

  const register: Body<RegisterInput> = async (req, res) => {
    await service.register(req.body);
    res.status(202).json({ data: null });
  };

  const verifyEmail: Body<VerifyEmailInput> = async (req, res) => {
    sendSignedIn(res, await service.verifyEmail(req.body, clientOf(req)));
  };

  const resendVerification: Body<EmailOnlyInput> = (req, res) => {
    service.resendVerification(req.body.email);
    res.status(202).json({ data: null });
  };

  const login: Body<LoginInput> = async (req, res) => {
    sendSignedIn(res, await service.login(req.body, clientOf(req)));
  };

  const refresh: Body<RefreshInput> = async (req, res) => {
    try {
      const { refreshToken, ...result } = await service.refresh(
        cookie.read(req),
        req.body.organizationId,
      );
      if (refreshToken) cookie.set(res, refreshToken);
      res.json({ data: result } satisfies ApiSuccess<RefreshResult>);
    } catch (error) {
      if (error instanceof AppError) cookie.clear(res);
      throw error;
    }
  };

  const logout: RequestHandler = async (req, res) => {
    await service.logout(cookie.read(req));
    cookie.clear(res);
    res.status(204).end();
  };

  const forgotPassword: Body<EmailOnlyInput> = (req, res) => {
    service.forgotPassword(req.body.email);
    res.status(202).json({ data: null });
  };

  const resetPassword: Body<ResetPasswordInput> = async (req, res) => {
    const email = await service.resetPassword(req.body);
    forgetFailedLogins(req as Request, email);
    res.status(204).end();
  };

  const changePassword: Body<ChangePasswordInput> = async (req, res) => {
    await service.changePassword(authOf(req), req.body);
    res.status(204).end();
  };

  const switchWorkspace: Body<SwitchWorkspaceInput> = async (req, res) => {
    const result = await service.switchWorkspace(authOf(req), req.body.organizationId);
    res.json({ data: result } satisfies ApiSuccess<SwitchWorkspaceResult>);
  };

  const getCurrentUser: RequestHandler = async (req, res) => {
    const { userId, organizationId } = authOf(req);
    const current = await service.getCurrentUser(userId, organizationId);
    res.json({ data: current } satisfies ApiSuccess<CurrentUser>);
  };

  const updateProfile: Body<UpdateProfileInput> = async (req, res) => {
    const user = await service.updateProfile(authOf(req).userId, req.body);
    res.json({ data: user } satisfies ApiSuccess<UserProfile>);
  };

  const listSessions: RequestHandler = async (req, res) => {
    const { userId, sessionId } = authOf(req);
    const list = await sessions.list(userId, sessionId);
    res.json({ data: list } satisfies ApiSuccess<SessionSummary[]>);
  };

  const endSession: RequestHandler<{ sessionId: string }> = async (req, res) => {
    await sessions.endOne(req.params.sessionId, authOf(req).userId);
    res.status(204).end();
  };

  const endOtherSessions: RequestHandler = async (req, res) => {
    const { userId, sessionId } = authOf(req);
    await sessions.endOthers(userPrincipal(userId), sessionId, 'revoked_by_user');
    res.status(204).end();
  };

  return {
    register,
    verifyEmail,
    resendVerification,
    login,
    refresh,
    logout,
    forgotPassword,
    resetPassword,
    changePassword,
    switchWorkspace,
    getCurrentUser,
    updateProfile,
    listSessions,
    endSession,
    endOtherSessions,
  };
}
