import { DEFAULT_GEMINI_VOICE } from '@/lib/config';
import type { GeminiSessionResponse, GroqSessionResponse } from '@/lib/protocol';
import { serverEnv } from '@/server/env';
import { GEMINI_LIVE_WS_URL, buildLiveSetup, mintLiveToken } from '@/server/gemini';
import { clientIp, isAllowedOrigin, jsonError, noStoreJson, readJson } from '@/server/http';
import { buildPersona } from '@/server/persona';
import { rateLimit } from '@/server/rate-limit';
import { newSessionId, signSession } from '@/server/session-token';
import { UpstreamError } from '@/server/upstream-error';
import { ValidationError, parseSessionRequest } from '@/server/validation';

export const maxDuration = 15;

/**
 * Starts a conversation session.
 * - gemini: mints a single-use ephemeral Live API token (the API key stays here).
 * - groq:   issues a signed, expiring session token for /api/groq/turn.
 */
export async function POST(request: Request) {
  const env = serverEnv();
  if (!isAllowedOrigin(request, env)) return jsonError(403, 'forbidden', 'Cross-origin requests are not allowed');

  const ip = clientIp(request);
  const perIp = rateLimit(`session:${ip}`, env.sessionsPerWindow, env.sessionWindowSeconds);
  if (!perIp.ok) return jsonError(429, 'rate-limited', 'Too many sessions, please wait', perIp.retryAfterSeconds);
  const global = rateLimit('session:global', env.globalSessionsPerHour, 3600);
  if (!global.ok) return jsonError(429, 'rate-limited', 'The service is busy, please try again soon', global.retryAfterSeconds);

  let body;
  try {
    body = parseSessionRequest(await readJson(request));
  } catch (error) {
    if (error instanceof ValidationError) return jsonError(400, 'bad-request', error.message);
    return jsonError(400, 'bad-request', 'Invalid JSON body');
  }

  const now = Date.now();
  if (body.provider === 'gemini') {
    if (!env.geminiApiKey) return jsonError(503, 'provider-unconfigured', 'Gemini is not configured on this server');
    const setup = buildLiveSetup({
      model: env.geminiLiveModel,
      voice: body.voice ?? DEFAULT_GEMINI_VOICE,
      systemInstruction: buildPersona({ mode: 'live', devanagariOk: true, language: body.language ?? 'auto' }),
    });
    try {
      const minted = await mintLiveToken({
        apiKey: env.geminiApiKey,
        setup,
        sessionSeconds: env.maxSessionSeconds,
        signal: AbortSignal.timeout(10_000),
        now,
      });
      const response: GeminiSessionResponse = {
        provider: 'gemini',
        token: minted.token,
        model: env.geminiLiveModel,
        wsUrl: GEMINI_LIVE_WS_URL,
        setup,
        expiresAt: minted.expiresAt,
        maxSessionSeconds: env.maxSessionSeconds,
      };
      return noStoreJson(response);
    } catch (error) {
      if (error instanceof UpstreamError) {
        return jsonError(error.code === 'rate-limited' ? 429 : 502, error.code, error.message, error.retryAfterSeconds);
      }
      console.error('[leemo] Gemini token error', error);
      return jsonError(502, 'network', 'Could not reach Gemini');
    }
  }

  if (!env.groqApiKey) return jsonError(503, 'provider-unconfigured', 'Groq is not configured on this server');
  const expiresAt = now + env.maxSessionSeconds * 1000;
  const sessionToken = signSession(
    { sid: newSessionId(), prv: 'groq', exp: Math.floor(expiresAt / 1000) + 60 },
    env.sessionSecret,
  );
  const response: GroqSessionResponse = {
    provider: 'groq',
    sessionToken,
    expiresAt,
    maxSessionSeconds: env.maxSessionSeconds,
    maxTurns: env.maxTurnsPerSession,
  };
  return noStoreJson(response);
}
