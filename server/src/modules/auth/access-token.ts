import { errors, jwtVerify, SignJWT } from 'jose';

const ALGORITHM = 'HS256';
const ISSUER = 'deskora';
const LIFETIME = '15m';

interface Claims {
  subject: string;
  sessionId: string;
  organizationId: string | null;
}
type Verified<T> = T & { expiresAt: Date };

/** Staff and customers have their own secret and audience, so neither token passes as the other. */
function createSigner(secret: string, audience: 'staff' | 'portal') {
  const key = new TextEncoder().encode(secret);
  return {
    sign: ({ subject, sessionId, organizationId }: Claims): Promise<string> =>
      new SignJWT({ sid: sessionId, ...(organizationId && { org: organizationId }) })
        .setProtectedHeader({ alg: ALGORITHM })
        .setSubject(subject)
        .setIssuer(ISSUER)
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime(LIFETIME)
        .sign(key),

    async verify(token: string): Promise<Verified<Claims> | null> {
      try {
        const { payload } = await jwtVerify<{ sid: string; org?: string }>(token, key, {
          algorithms: [ALGORITHM],
          issuer: ISSUER,
          audience,
          requiredClaims: ['sub', 'sid', 'exp'],
        });
        return {
          subject: payload.sub as string,
          sessionId: payload.sid,
          organizationId: payload.org ?? null,
          expiresAt: new Date((payload.exp as number) * 1000),
        };
      } catch (error) {
        if (error instanceof errors.JOSEError) return null;
        throw error;
      }
    },
  };
}

export interface AccessClaims {
  userId: string;
  sessionId: string;
  /** The workspace this token was made for. A claim to check, not proof of access. */
  organizationId: string | null;
}

export interface AccessTokens {
  sign(claims: AccessClaims): Promise<string>;
  /** Returns null for anything that is not a valid, unexpired staff token. */
  verify(token: string): Promise<Verified<AccessClaims> | null>;
}

/** The token carries no role. Permissions are read from the database on every request. */
export function createAccessTokens(secret: string): AccessTokens {
  const signer = createSigner(secret, 'staff');
  return {
    sign: ({ userId, ...claims }) => signer.sign({ subject: userId, ...claims }),
    async verify(token) {
      const claims = await signer.verify(token);
      if (!claims) return null;
      const { subject, ...rest } = claims;
      return { userId: subject, ...rest };
    },
  };
}

export interface PortalClaims {
  customerId: string;
  sessionId: string;
  organizationId: string;
}

export interface PortalTokens {
  sign(claims: PortalClaims): Promise<string>;
  /** Returns null for anything that is not a valid, unexpired customer token. */
  verify(token: string): Promise<Verified<PortalClaims> | null>;
}

/** For customers. The login that hands these out comes in Phase 8. */
export function createPortalTokens(secret: string): PortalTokens {
  const signer = createSigner(secret, 'portal');
  return {
    sign: ({ customerId, ...claims }) => signer.sign({ subject: customerId, ...claims }),
    async verify(token) {
      const claims = await signer.verify(token);
      if (!claims?.organizationId) return null;
      const { subject, organizationId, ...rest } = claims;
      return { customerId: subject, organizationId, ...rest };
    },
  };
}
