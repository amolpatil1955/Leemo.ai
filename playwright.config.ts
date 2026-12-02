import path from 'node:path';
import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3100);
export const FAKE_SPEECH = path.resolve(__dirname, 'tests/e2e/.fixtures/speech.wav');

/**
 * End-to-end tests run against the production build (`npm run build` first).
 * They use a real Chrome with a fake microphone that plays a generated
 * speech-like WAV, and mock the AI providers at the network layer, so no
 * API keys are needed and nothing is billed.
 *
 * Uses the locally installed Google Chrome by default; set PW_CHANNEL=chromium
 * (after `npx playwright install chromium`) to use Playwright's bundled browser.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.PW_CHANNEL === 'chromium' ? undefined : (process.env.PW_CHANNEL ?? 'chrome'),
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${FAKE_SPEECH}`,
        '--autoplay-policy=no-user-gesture-required',
        '--enable-unsafe-swiftshader',
        '--use-angle=swiftshader',
      ],
    },
    permissions: ['microphone'],
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/providers`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // No real keys: every AI call in the suite is mocked.
    env: { GEMINI_API_KEY: '', GROQ_API_KEY: '' },
  },
});
