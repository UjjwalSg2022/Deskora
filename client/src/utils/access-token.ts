interface Claims {
  sub?: string;
  iat?: number;
  exp?: number;
}

/**
 * Reads an access token without checking the signature. That is fine here, because the
 * browser uses it only to notice that another person signed in, and to renew it in time.
 */
function claimsOf(accessToken: string): Claims {
  try {
    const payload = accessToken.split('.')[1] ?? '';
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as Claims;
  } catch {
    return {};
  }
}

export const userIdOf = (accessToken: string): string | null => claimsOf(accessToken).sub ?? null;

/** How long the token was made for. The clock of this device may be wrong, so it is not used. */
export function lifetimeOf(accessToken: string): number | null {
  const { iat, exp } = claimsOf(accessToken);
  return iat !== undefined && exp !== undefined ? (exp - iat) * 1000 : null;
}
