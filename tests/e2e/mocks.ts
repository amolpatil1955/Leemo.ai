import type { Page } from '@playwright/test';

export function providersInfo(gemini: boolean, groq: boolean) {
  return {
    gemini: { available: gemini, model: 'gemini-3.8-live' },
    groq: { available: groq, chatModel: 'openai/gpt-oss-120b', sttModel: 'whisper-large-v3-turbo', ttsEngines: gemini ? ['gemini', 'groq'] : ['groq'] },
    defaultProvider: gemini ? 'gemini' : groq ? 'groq' : 'demo',
    maxSessionSeconds: 900,
  };
}

export async function mockProviders(page: Page, gemini: boolean, groq: boolean) {
  await page.route('**/api/providers', (route) => route.fulfill({ json: providersInfo(gemini, groq) }));
}

/** Base64 PCM16 tone (what Gemini / our NDJSON stream send). */
export function toneBase64(seconds: number, rate = 24_000, freq = 220): string {
  const n = Math.round(seconds * rate);
  const buf = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const v = 0.35 * Math.sin(2 * Math.PI * freq * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 5 * t));
    buf.writeInt16LE(Math.round(v * 32767), i * 2);
  }
  return buf.toString('base64');
}

/** Accepts the first-run privacy dialog when it appears. */
export async function startConversation(page: Page) {
  await page.getByRole('button', { name: 'Start talking to Leemo' }).click();
  // Fresh browser contexts always see the first-run privacy dialog.
  await page.getByRole('dialog', { name: 'Ready to meet Leemo?' }).getByRole('button', { name: 'Allow microphone & start' }).click();
}

/** The conversation state badge above the mic button. */
export const badge = (page: Page) => page.getByTestId('state-badge');

/** The WebGL scene canvas (the waveform is a canvas too). */
export const sceneCanvas = (page: Page) => page.getByLabel('Leemo, your AI companion').locator('canvas');

/** Our error toast (Next.js also renders an empty role="alert" route announcer). */
/** Opens the provider menu in the top bar and picks a provider. */
export async function chooseProvider(page: Page, name: RegExp) {
  await page.getByRole('button', { name: /AI provider/ }).filter({ visible: true }).click();
  await page.getByRole('radio', { name }).click();
}

/** The live transcript in the side panel. */
export const transcript = (page: Page) => page.getByTestId('transcript');

export const toast = (page: Page) => page.getByRole('alert').filter({ hasText: /\S/ });
