import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Short-lived signed session tokens for the Groq pipeline (Groq has no
 * ephemeral client credentials, so its key never leaves the server and the
 * browser only receives this opaque, expiring, HMAC-signed token).
 */
export interface SessionClaims {
  /** Session id. */
  sid: string;
  /** Provider the session was issued for. */
  prv: 'groq';
  /** Expiry (unix seconds). */
  exp: number;
}

const holder = globalThis as unknown as { __leemoSessionSecret?: Buffer };

function secret(configured: string): Buffer {
  if (configured) return Buffer.from(configured, 'utf8');
  // Per-process fallback: fine for a single instance; set SESSION_SECRET when scaling out.
  holder.__leemoSessionSecret ??= randomBytes(32);
  return holder.__leemoSessionSecret;
}

const b64url = (buf: Buffer) => buf.toString('base64url');

export function signSession(claims: SessionClaims, configuredSecret: string): string {
  const payload = b64url(Buffer.from(JSON.stringify(claims), 'utf8'));
  const sig = b64url(createHmac('sha256', secret(configuredSecret)).update(payload).digest());
  return `${payload}.${sig}`;
}

export function verifySession(token: string | null | undefined, configuredSecret: string, nowSeconds = Math.floor(Date.now() / 1000)): SessionClaims | null {
  if (!token || token.length > 512) return null;
  const [payload, sig, extra] = token.split('.');
  if (!payload || !sig || extra !== undefined) return null;
  const expected = createHmac('sha256', secret(configuredSecret)).update(payload).digest();
  let given: Buffer;
  try {
    given = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SessionClaims;
    if (claims.prv !== 'groq' || typeof claims.sid !== 'string' || typeof claims.exp !== 'number') return null;
    if (claims.exp < nowSeconds) return null;
    return claims;
  } catch {
    return null;
  }
}

export function newSessionId(): string {
  return randomBytes(12).toString('base64url');
}
