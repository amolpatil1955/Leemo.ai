import { expect, test } from '@playwright/test';
import { badge, chooseProvider, mockProviders, sceneCanvas, startConversation, toast, toneBase64, transcript } from './mocks';

test.describe('shell & branding', () => {
  test('renders the Leemo AI experience', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Leemo AI — Your AI Friend Comes Alive\./);
    await expect(page.getByRole('heading', { name: 'Leemo AI' })).toContainText('leemo.');
    await expect(page.getByText('Online', { exact: true })).toBeVisible();
    await expect(page.getByText(/no AI keys are configured/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'AI provider: Echo demo' }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Conversation' })).toBeVisible();
    await expect(sceneCanvas(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start talking to Leemo' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'End conversation' })).toBeDisabled();
  });

  test('security headers are set', async ({ request }) => {
    const res = await request.get('/');
    const csp = res.headers()['content-security-policy'];
    expect(csp).toContain("connect-src 'self' wss://generativelanguage.googleapis.com");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers()['permissions-policy']).toContain('microphone=(self)');
  });

  test('tapping Leemo triggers a reaction', async ({ page }) => {
    await page.goto('/');
    await expect(sceneCanvas(page)).toBeVisible();
    await page.waitForTimeout(3000); // model load
    // Leemo is centred in the area left free by the side panel (right) and the dock (bottom).
    const viewport = page.viewportSize()!;
    const freeWidth = viewport.width >= 1024 ? viewport.width - 380 : viewport.width;
    await page.mouse.click(freeWidth / 2, viewport.height * 0.4);
    await expect(page.getByTestId('tap-ripple').first()).toBeAttached();
  });
});

test.describe('microphone & privacy', () => {
  test('explains privacy before asking for the microphone', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Start talking to Leemo' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ready to meet Leemo?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('does not record or store your audio');
    await dialog.getByRole('button', { name: 'Not now' }).click();
    await expect(dialog).toBeHidden();
  });

  test('denied permission shows a recoverable error', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
    });
    await page.goto('/');
    await startConversation(page);
    const alert = toast(page);
    await expect(alert).toContainText('Microphone blocked');
    await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reconnect' })).toBeVisible();
  });

  test('missing microphone points to settings', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('none', 'NotFoundError'));
    });
    await page.goto('/');
    await startConversation(page);
    await expect(toast(page)).toContainText('No microphone found');
    await page.getByRole('button', { name: 'Open settings' }).last().click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  });
});

test.describe('echo demo (no AI)', () => {
  test('streams the mic, repeats it with lip-synced playback, and releases the mic', async ({ page }) => {
    await page.goto('/');
    await startConversation(page);
    await expect(page.getByText('Live', { exact: true })).toBeVisible();
    await expect(badge(page)).toContainText('Listening');
    await expect(badge(page)).toContainText('Leemo is speaking', { timeout: 20_000 });
    await expect(badge(page)).toContainText('Listening', { timeout: 20_000 });
    await page.getByRole('button', { name: 'End conversation' }).click();
    await expect(page.getByRole('button', { name: 'Start talking to Leemo' })).toBeVisible();
    await expect(page.getByText('Online', { exact: true })).toBeVisible();
  });

  test('mute toggles the microphone', async ({ page }) => {
    await page.goto('/');
    await startConversation(page);
    await expect(badge(page)).toContainText('Listening');
    await page.getByRole('button', { name: 'Mute microphone' }).click();
    await expect(badge(page)).toContainText('Mic muted');
    await page.getByRole('button', { name: 'Unmute microphone' }).click();
    await expect(badge(page)).toContainText('Listening');
  });
});

test.describe('Gemini Live (mocked WebSocket)', () => {
  test.beforeEach(async ({ page }) => {
    await mockProviders(page, true, true);
    await page.route('**/api/session', (route) =>
      route.fulfill({
        json: {
          provider: 'gemini',
          token: 'auth_tokens/e2e',
          model: 'gemini-3.8-live',
          wsUrl: 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained',
          setup: { model: 'models/gemini-3.8-live', generationConfig: { responseModalities: ['AUDIO'] } },
          expiresAt: Date.now() + 600_000,
          maxSessionSeconds: 900,
        },
      }),
    );
  });

  test('real-time speech-to-speech: setup, mic streaming, playback, captions, interruption', async ({ page }) => {
    const received: Array<Record<string, any>> = [];
    let replied = false;
    await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
      ws.onMessage((raw) => {
        const msg = JSON.parse(raw.toString());
        received.push(msg);
        if (msg.setup) ws.send(Buffer.from(JSON.stringify({ setupComplete: {} })));
        const audioIn = received.filter((m) => m.realtimeInput?.audio).length;
        if (audioIn === 20 && !replied) {
          replied = true;
          ws.send(JSON.stringify({ serverContent: { inputTranscription: { text: 'Namaste Leemo' } } }));
          for (let i = 0; i < 8; i++) {
            ws.send(
              JSON.stringify({
                serverContent: {
                  modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: toneBase64(0.5) } }] },
                  outputTranscription: i === 0 ? { text: 'Namaste! Kaise ho?' } : undefined,
                },
              }),
            );
          }
          setTimeout(() => ws.send(JSON.stringify({ serverContent: { interrupted: true } })), 1500);
        }
      });
    });

    await page.goto('/');
    await expect(page.getByRole('button', { name: 'AI provider: Gemini Live' }).filter({ visible: true })).toBeVisible();
    await expect(page.getByTestId('mode-badge').filter({ visible: true })).toHaveText('Real AI');
    await startConversation(page);
    await expect(page.getByText('Live', { exact: true })).toBeVisible();
    await expect(badge(page)).toContainText('Leemo is speaking', { timeout: 20_000 });
    await expect(transcript(page).getByText('Namaste! Kaise ho?')).toBeVisible();
    await expect(transcript(page).getByText('Namaste Leemo')).toBeVisible();
    // Interruption flushes the remaining ~2.5 s of audio immediately.
    await expect(badge(page)).toContainText('Listening', { timeout: 3_000 });

    const setup = received.find((m) => m.setup)!.setup;
    expect(setup.model).toBe('models/gemini-3.8-live');
    expect(setup.sessionResumption).toEqual({});
    const audio = received.find((m) => m.realtimeInput?.audio)!.realtimeInput.audio;
    expect(audio.mimeType).toBe('audio/pcm;rate=16000');
    expect(Buffer.from(audio.data, 'base64').length).toBe(1024); // 512 samples = 32 ms frames
  });

  test('dropped connections show reconnecting, then resume', async ({ page }) => {
    let connections = 0;
    const setups: Array<Record<string, any>> = [];
    await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
      connections++;
      const id = connections;
      ws.onMessage((raw) => {
        const msg = JSON.parse(raw.toString());
        if (!msg.setup) return;
        setups.push(msg.setup);
        ws.send(JSON.stringify({ setupComplete: {} }));
        ws.send(JSON.stringify({ sessionResumptionUpdate: { newHandle: `h${id}`, resumable: true } }));
        if (id === 1) setTimeout(() => ws.close({ code: 1011, reason: 'Internal error' }), 800);
      });
    });
    // Record every status text change: the reconnect can complete in well under a second.
    await page.addInitScript(() => {
      const log: string[] = ((window as unknown as { __statusLog: string[] }).__statusLog = []);
      new MutationObserver(() => {
        for (const el of document.querySelectorAll('[role="status"]')) log.push(el.textContent ?? '');
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    await page.goto('/');
    await startConversation(page);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __statusLog: string[] }).__statusLog.join('|')), { timeout: 15_000 })
      .toContain('Reconnecting');
    await expect(page.getByText('Live', { exact: true })).toBeVisible({ timeout: 15_000 });
    expect(setups[1].sessionResumption).toEqual({ handle: 'h1' });
  });

  test('provider errors are shown clearly', async ({ page }) => {
    await page.route('**/api/session', (route) =>
      route.fulfill({ status: 429, json: { error: { code: 'rate-limited', message: 'slow', retryAfterSeconds: 42 } }, headers: { 'retry-after': '42' } }),
    );
    await page.goto('/');
    await startConversation(page);
    await expect(toast(page)).toContainText('Slow down a little');
    await expect(toast(page)).toContainText('42 s');
  });
});

test.describe('Groq pipeline (mocked API)', () => {
  test('switching to Groq: utterance upload, streamed reply, captions', async ({ page }) => {
    await mockProviders(page, true, true);
    await page.route('**/api/session', (route) =>
      route.fulfill({ json: { provider: 'groq', sessionToken: 'e2e.token', expiresAt: Date.now() + 600_000, maxSessionSeconds: 900, maxTurns: 100 } }),
    );
    let uploaded = 0;
    await page.route('**/api/groq/turn', async (route) => {
      uploaded = route.request().postDataBuffer()?.length ?? 0;
      expect(route.request().headers()['x-leemo-session']).toBe('e2e.token');
      const lines = [
        { t: 'transcript', text: 'Tell me something fun' },
        { t: 'text', delta: 'Cats sleep ' },
        { t: 'text', delta: 'sixteen hours a day!' },
        { t: 'audio', rate: 24000, data: toneBase64(1.5) },
        { t: 'done', text: 'Cats sleep sixteen hours a day!', timings: {} },
      ];
      await route.fulfill({ contentType: 'application/x-ndjson', body: lines.map((l) => JSON.stringify(l)).join('\n') + '\n' });
    });

    await page.goto('/');
    await chooseProvider(page, /Groq/);
    await expect(page.getByRole('button', { name: 'AI provider: Groq' }).filter({ visible: true })).toBeVisible();
    await page.getByRole('button', { name: 'Open settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' }).getByLabel('Speech engine')).toBeVisible();
    await page.keyboard.press('Escape');

    await startConversation(page);
    await expect(badge(page)).toContainText(/Thinking|Leemo is speaking/, { timeout: 20_000 });
    await expect(badge(page)).toContainText('Leemo is speaking', { timeout: 20_000 });
    await expect(transcript(page).getByText('Cats sleep sixteen hours a day!')).toBeVisible();
    await expect(transcript(page).getByText('Tell me something fun')).toBeVisible();
    expect(uploaded).toBeGreaterThan(10_000); // a real WAV utterance was uploaded
  });
});

test.describe('settings & provider switching', () => {
  test('unconfigured providers are disabled; demo is always available', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /AI provider/ }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitemradio', { name: 'Gemini Live' })).toHaveAttribute('aria-disabled', 'true');
    await expect(menu.getByRole('menuitemradio', { name: 'Groq' })).toHaveAttribute('aria-disabled', 'true');
    await expect(menu.getByRole('menuitemradio', { name: 'Echo demo' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Open settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toContainText('never records or stores your audio');
  });

  test('switching provider updates the mode badge', async ({ page }) => {
    await mockProviders(page, true, true);
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'AI provider: Gemini Live' }).filter({ visible: true })).toBeVisible();
    await chooseProvider(page, /Echo demo/);
    await expect(page.getByRole('button', { name: 'AI provider: Echo demo' }).filter({ visible: true })).toBeVisible();
    await expect(page.getByText(/Leemo repeats what you say\. No AI is used\./)).toBeVisible();
  });

  test('offline state is reported', async ({ page, context }) => {
    await page.goto('/');
    await context.setOffline(true);
    await expect(page.getByText('Offline', { exact: true })).toBeVisible();
    await expect(page.getByText(/You are offline/)).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText('Online', { exact: true })).toBeVisible();
  });
});

test.describe('graceful fallbacks', () => {
  test('without WebGL, a lip-synced 2D Leemo is shown', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, ...args: unknown[]) => unknown;
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        configurable: true,
        value: function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
          if (/webgl/.test(type)) return null;
          return original.call(this, type, ...rest);
        },
      });
    });
    await page.goto('/');
    await expect(page.getByRole('img', { name: 'Leemo (2D)' })).toBeVisible();
    await expect(page.getByText(/3D is unavailable/)).toBeVisible();
  });
});

for (const [name, width, height] of [
  ['desktop', 1440, 900],
  ['tablet', 820, 1180],
  ['mobile', 390, 844],
  ['small-mobile', 360, 640],
] as const) {
  test(`responsive layout: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.waitForTimeout(1500);
    const overflow = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth - window.innerWidth,
      y: document.documentElement.scrollHeight - window.innerHeight,
    }));
    expect(overflow.x).toBeLessThanOrEqual(0);
    expect(overflow.y).toBeLessThanOrEqual(0);
    for (const label of ['Start talking to Leemo', 'Open settings', 'End conversation']) {
      const box = (await page.getByRole('button', { name: label }).first().boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
    await page.getByRole('button', { name: 'Open settings' }).click();
    const aside = page.getByTestId('settings-panel');
    await aside.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished))); // open animation done
    const panel = (await aside.boundingBox())!;
    expect(panel.width).toBeLessThanOrEqual(width);
    expect(panel.y + panel.height).toBeLessThanOrEqual(height + 1);
    await page.screenshot({ path: `test-results/layout-${name}.png` });
  });
}
