/**
 * Server-side configuration. Read lazily on every call so runtime environment
 * variables (not just build-time ones) are honoured. Never import from client code.
 */
function str(name: string, fallback = ''): string {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : fallback;
}

function int(name: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function serverEnv() {
  return {
    geminiApiKey: str('GEMINI_API_KEY'),
    groqApiKey: str('GROQ_API_KEY'),
    geminiLiveModel: str('GEMINI_LIVE_MODEL', 'gemini-3.8-live'),
    geminiTtsModel: str('GEMINI_TTS_MODEL', 'gemini-3.8-flash-lite-tts'),
    groqChatModel: str('GROQ_CHAT_MODEL', 'openai/gpt-oss-120b'),
    groqSttModel: str('GROQ_STT_MODEL', 'whisper-large-v3-turbo'),
    groqTtsModel: str('GROQ_TTS_MODEL', 'canopylabs/orpheus-v1-english'),
    sessionSecret: str('SESSION_SECRET'),
    allowedOrigins: str('ALLOWED_ORIGINS')
      .split(',')
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean),
    maxSessionSeconds: int('MAX_SESSION_MINUTES', 15, 1, 120) * 60,
    sessionsPerWindow: int('RATE_LIMIT_SESSIONS', 12, 1, 1000),
    sessionWindowSeconds: int('RATE_LIMIT_SESSIONS_WINDOW_SECONDS', 600, 10, 86_400),
    turnsPerMinute: int('RATE_LIMIT_TURNS_PER_MINUTE', 20, 1, 600),
    maxTurnsPerSession: int('MAX_TURNS_PER_SESSION', 120, 1, 10_000),
    globalSessionsPerHour: int('RATE_LIMIT_GLOBAL_SESSIONS_PER_HOUR', 500, 1, 1_000_000),
  };
}

export type ServerEnv = ReturnType<typeof serverEnv>;
