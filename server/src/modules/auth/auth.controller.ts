import type {
  ApiSuccess,
  ChangePasswordInput,
  EmailOnlyInput,
  LoginInput,
  RefreshResult,
  RegisterInput,
  ResetPasswordInput,
  SessionSummary,
  SignInResult,
  UpdateProfileInput,
  UserProfile,
  VerifyEmailInput,
} from '@deskora/shared';
import type { Request, RequestHandler, Response } from 'express';
import { authOf } from '../../middlewares/authenticate';
import { AppError } from '../../utils/app-error';
import type { AuthService, SignedIn } from './auth.service';
import type { RefreshCookie } from './refresh-cookie';
import * as sessions from './session.service';

type Body<T> = RequestHandler<Record<string, string>, unknown, T>;

export interface AuthControllerDependencies {
  service: AuthService;
  cookie: RefreshCookie;
  /** Called after a password reset, so earlier failed logins no longer block the person. */
  forgetFailedLogins: (req: Request, email: string) => void;
}

const clientOf = (req: Pick<Request, 'get' | 'ip'>): sessions.ClientInfo => ({
  userAgent: req.get('User-Agent'),
  ip: req.ip,
});

export function createAuthController(dependencies: AuthControllerDependencies) {
  const { service, cookie, forgetFailedLogins } = dependencies;

  function sendSignedIn(res: Response, { accessToken, refreshToken, user }: SignedIn): void {
    cookie.set(res, refreshToken);
    res.json({ data: { accessToken, user } } satisfies ApiSuccess<SignInResult>);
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

  const refresh: RequestHandler = async (req, res) => {
    try {
      const { accessToken, refreshToken } = await service.refresh(cookie.read(req));
      if (refreshToken) cookie.set(res, refreshToken);
      res.json({ data: { accessToken } } satisfies ApiSuccess<RefreshResult>);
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

  const getProfile: RequestHandler = async (req, res) => {
    const user = await service.getProfile(authOf(req).userId);
    res.json({ data: user } satisfies ApiSuccess<UserProfile>);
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
    await sessions.endOthers(userId, sessionId, 'revoked_by_user');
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
    getProfile,
    updateProfile,
    listSessions,
    endSession,
    endOtherSessions,
  };
}
