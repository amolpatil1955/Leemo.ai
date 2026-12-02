import { AppError, codeFromStatus, type ErrorCode } from '@/lib/errors';
import type { ApiErrorBody, ProvidersInfo, SessionRequest, SessionResponse } from '@/lib/protocol';

const KNOWN: ErrorCode[] = ['rate-limited', 'provider-unconfigured', 'auth', 'quota', 'bad-request', 'network', 'upstream'];

export async function apiError(response: Response): Promise<AppError> {
  let body: ApiErrorBody | null = null;
  try {
    body = (await response.json()) as ApiErrorBody;
  } catch {
    /* not JSON */
  }
  const raw = body?.error?.code as ErrorCode | undefined;
  const code = raw && KNOWN.includes(raw) ? raw : codeFromStatus(response.status);
  return new AppError(code, undefined, {
    retryAfterSeconds: body?.error?.retryAfterSeconds ?? (Number(response.headers.get('retry-after')) || undefined),
    detail: body?.error?.message,
  });
}

export async function requestSession<T extends SessionResponse>(request: SessionRequest, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
      cache: 'no-store',
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new AppError(navigator.onLine === false ? 'offline' : 'network', undefined, { cause: error });
  }
  if (!response.ok) throw await apiError(response);
  return (await response.json()) as T;
}

export async function fetchProviders(signal?: AbortSignal): Promise<ProvidersInfo> {
  const response = await fetch('/api/providers', { cache: 'no-store', signal });
  if (!response.ok) throw await apiError(response);
  return (await response.json()) as ProvidersInfo;
}
