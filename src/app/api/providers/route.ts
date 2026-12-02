import { connection } from 'next/server';
import type { ProvidersInfo } from '@/lib/protocol';
import { serverEnv } from '@/server/env';
import { noStoreJson } from '@/server/http';

/** Reports which providers have server-side keys (never the keys themselves). */
export async function GET() {
  await connection(); // evaluate at request time so runtime env vars are honoured
  const env = serverEnv();
  const gemini = Boolean(env.geminiApiKey);
  const groq = Boolean(env.groqApiKey);
  const info: ProvidersInfo = {
    gemini: { available: gemini, model: env.geminiLiveModel },
    groq: {
      available: groq,
      chatModel: env.groqChatModel,
      sttModel: env.groqSttModel,
      ttsEngines: [...(gemini ? (['gemini'] as const) : []), ...(groq ? (['groq'] as const) : [])],
    },
    defaultProvider: gemini ? 'gemini' : groq ? 'groq' : 'demo',
    maxSessionSeconds: env.maxSessionSeconds,
  };
  return noStoreJson(info);
}
