import { errors, jwtVerify, SignJWT } from 'jose';

const ALGORITHM = 'HS256';
const ISSUER = 'deskora';
const AUDIENCE = 'staff';
const LIFETIME = '15m';

export interface AccessClaims {
  userId: string;
  sessionId: string;
  /** The workspace this token was made for. A claim to check, not proof of access. */
  organizationId: string | null;
}

export interface AccessTokens {
  sign(claims: AccessClaims): Promise<string>;
  /** Returns null for anything that is not a valid, unexpired staff token. */
  verify(token: string): Promise<AccessClaims | null>;
}

/** The token carries no role. Permissions are read from the database on every request. */
export function createAccessTokens(secret: string): AccessTokens {
  const key = new TextEncoder().encode(secret);
  return {
    sign: ({ userId, sessionId, organizationId }) =>
      new SignJWT({ sid: sessionId, ...(organizationId && { org: organizationId }) })
        .setProtectedHeader({ alg: ALGORITHM })
        .setSubject(userId)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(LIFETIME)
        .sign(key),

    async verify(token) {
      try {
        const { payload } = await jwtVerify<{ sid: string; org?: string }>(token, key, {
          algorithms: [ALGORITHM],
          issuer: ISSUER,
          audience: AUDIENCE,
          requiredClaims: ['sub', 'sid', 'exp'],
        });
        return {
          userId: payload.sub as string,
          sessionId: payload.sid,
          organizationId: payload.org ?? null,
        };
      } catch (error) {
        if (error instanceof errors.JOSEError) return null;
        throw error;
      }
    },
  };
}
