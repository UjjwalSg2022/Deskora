import { z } from 'zod';
import {
  email,
  existingPassword,
  hasChanges,
  newPassword,
  NO_CHANGES,
  objectId,
  oneTimeToken,
  personName,
  timezone,
} from './fields';
import type { Permission } from './permissions';
import type { WorkspaceSummary } from './workspaces';

export const registerSchema = z.strictObject({ name: personName, email, password: newPassword });
export const verifyEmailSchema = z.strictObject({
  token: oneTimeToken,
  password: existingPassword,
});
export const emailOnlySchema = z.strictObject({ email });
export const loginSchema = z.strictObject({ email, password: existingPassword });
export const resetPasswordSchema = z.strictObject({ token: oneTimeToken, password: newPassword });
export const changePasswordSchema = z.strictObject({
  currentPassword: existingPassword,
  newPassword,
});
export const updateProfileSchema = z
  .strictObject({ name: personName.optional(), timezone: timezone.optional() })
  .refine(hasChanges, NO_CHANGES);
/** The body may be left out. */
export const refreshSchema = z.strictObject({ organizationId: objectId.optional() }).default({});
export const switchWorkspaceSchema = z.strictObject({ organizationId: objectId });

export type RegisterInput = z.infer<typeof registerSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type EmailOnlyInput = z.infer<typeof emailOnlySchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type SwitchWorkspaceInput = z.infer<typeof switchWorkspaceSchema>;

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  timezone: string | null;
}

export interface SignInResult {
  accessToken: string;
  user: UserProfile;
  workspaces: WorkspaceSummary[];
  /** The workspace this access token works in, or null if there is none. */
  activeWorkspaceId: string | null;
}

export interface RefreshResult {
  accessToken: string;
  activeWorkspaceId: string | null;
}

export type SwitchWorkspaceResult = RefreshResult;

export interface CurrentUser {
  user: UserProfile;
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  /** What the person may do in the active workspace. For showing controls, never for security. */
  permissions: Permission[];
}

export interface SessionSummary {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

/** Refresh and logout use a cookie, so they need this header as proof against forged requests. */
export const CLIENT_HEADER = 'X-Deskora-Client';
