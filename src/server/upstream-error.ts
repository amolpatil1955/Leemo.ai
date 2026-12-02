import type { ErrorCode } from '@/lib/errors';

/** Error from an AI provider, mapped to one of our error codes (never leaks the key). */
export class UpstreamError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'UpstreamError';
  }
}

export async function upstreamErrorFrom(provider: string, response: Response): Promise<UpstreamError> {
  let detail = '';
  let upstreamCode = '';
  try {
    const body = (await response.json()) as { error?: { message?: string; code?: string | number; status?: string } };
    detail = body.error?.message ?? '';
    upstreamCode = String(body.error?.code ?? body.error?.status ?? '');
  } catch {
    /* non-JSON error */
  }
  const retryAfter = Number(response.headers.get('retry-after')) || undefined;
  const s = response.status;
  let code: ErrorCode = 'upstream';
  if (s === 429 || upstreamCode === 'rate_limit_exceeded' || upstreamCode === 'RESOURCE_EXHAUSTED') {
    code = /quota|per day|\(TPD\)|\(RPD\)/i.test(detail) ? 'quota' : 'rate-limited';
  } else if (s === 401 || s === 403) code = 'auth';
  else if (s === 400 && /terms/i.test(detail)) code = 'auth';
  else if (s === 400 || s === 413 || s === 422) code = 'bad-request';
  // Log server-side for operators; the client gets a generic message.
  console.warn(`[leemo] ${provider} upstream ${s} ${upstreamCode}: ${detail.slice(0, 300)}`);
  const hint = upstreamCode === 'model_terms_required' ? ' (accept the model terms in the Groq console)' : '';
  return new UpstreamError(code, s, `${provider} returned ${s}${hint}`, retryAfter);
}
