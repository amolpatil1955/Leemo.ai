import type { ApiErrorBody } from '@/lib/protocol';
import type { ServerEnv } from './env';

export function jsonError(status: number, code: string, message: string, retryAfterSeconds?: number): Response {
  const body: ApiErrorBody = { error: { code, message, ...(retryAfterSeconds ? { retryAfterSeconds } : {}) } };
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (retryAfterSeconds) headers['Retry-After'] = String(retryAfterSeconds);
  return Response.json(body, { status, headers });
}

export function noStoreJson(data: unknown, init: ResponseInit = {}): Response {
  return Response.json(data, { ...init, headers: { 'Cache-Control': 'no-store', ...(init.headers ?? {}) } });
}

/** Best-effort client IP (first X-Forwarded-For hop set by the platform proxy). */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim().slice(0, 64);
  return (request.headers.get('x-real-ip') ?? 'local').slice(0, 64);
}

/**
 * Rejects cross-site browser requests. Browsers always send `Origin` on POST;
 * it must match this host or one of ALLOWED_ORIGINS.
 */
export function isAllowedOrigin(request: Request, env: ServerEnv): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none' && env.allowedOrigins.length === 0) return false;
  const origin = request.headers.get('origin');
  if (!origin) return true; // non-browser clients still face rate limits
  const normalized = origin.replace(/\/$/, '');
  if (env.allowedOrigins.includes(normalized)) return true;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (!host) return false;
  try {
    return new URL(normalized).host === host.split(',')[0].trim();
  } catch {
    return false;
  }
}

/** Reads a JSON body with a hard size cap. */
export async function readJson(request: Request, maxBytes = 4_096): Promise<unknown> {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > maxBytes) throw new RangeError('Body too large');
  const text = await request.text();
  if (text.length > maxBytes) throw new RangeError('Body too large');
  return text ? JSON.parse(text) : {};
}
