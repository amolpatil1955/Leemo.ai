# leemo. — Your AI Friend Comes Alive.

**Leemo AI** is a voice-first AI companion. You talk out loud, and Leemo, an expressive 3D character in a minimal studio, listens, thinks and answers in real time. Its mouth moves with the AI audio that is actually playing.

The interface is built with **shadcn/ui** (Radix primitives, Nova preset) on Tailwind v4. Leemo's 3D stage fills the screen and the HUD floats above it as frosted-glass panels, with animated menus, sheets, dialogs and tooltips:
- **Top bar:** brand, AI provider picker (with Real AI / No AI labels), connection status, settings.
- **Stage:** Leemo, a state pill (Ready / Connecting / Listening / Thinking / Speaking / Disconnected), session timer, and a control bar with a live waveform, volume, the talk/mute button and end call.
- **Side panel:** the live conversation transcript (memory only) and session details (model, voice, response latency). On phones it opens as a bottom sheet.

- **Two real AI providers behind one interface**
  - **Gemini Live** (default): native speech-to-speech over a WebSocket.
  - **Groq**: Whisper speech-to-text, then a fast GPT-OSS model, then natural text-to-speech.
- **Echo demo** when no keys are configured: Leemo repeats what you say in a funny voice. It's clearly labelled as *no AI*, and audio never leaves the device.
- English, Hindi and Hinglish, hands-free turn-taking, interruptions (barge-in), live captions.
- Lightweight: the 3D scene is code-split, the character is a 330 KB meshopt-compressed GLB, graphics quality adapts to the device, and a 2D fallback appears without WebGL.

---

## Quick start

```bash
npm install
cp .env.example .env.local     # add GEMINI_API_KEY and/or GROQ_API_KEY
npm run dev                    # http://localhost:3000
```

Requirements: Node 22+, a recent Chrome, Edge, Safari or Firefox, and a microphone. The mic only works on `https://` or `localhost`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | for Gemini | Gemini Live (default provider) and multilingual/Hindi TTS in the Groq pipeline |
| `GROQ_API_KEY` | for Groq | Whisper STT, GPT-OSS chat, Orpheus TTS (`gsk_…`) |
| `SESSION_SECRET` | multi-instance | Signs Groq session tokens; set the same value on every instance |

All optional settings are in [.env.example](.env.example): model overrides, rate limits, session length and allowed origins. With no keys the app runs in **Echo demo** mode, and the header says so.

---

## How it works

```
Browser                                                     Server (Next.js route handlers)
─────────────────────────────────────────────────────────   ─────────────────────────────────────────
Mic ─► capture AudioWorklet (16 kHz PCM16, 32 ms frames)
        │  echo guard ─► local VAD (UI state / turn ends)
        ▼
  ConversationController ─► RealtimeProvider interface
        │                    ├─ GeminiLiveProvider ──── POST /api/session ─► mints ephemeral token
        │                    │     └─ WebSocket ─────────────────────────────► Gemini Live (direct)
        │                    ├─ GroqPipelineProvider ── POST /api/session ─► signed session token
        │                    │     └─ POST /api/groq/turn (WAV) ───────────► Whisper ► GPT-OSS ► TTS
        │                    │           ◄── NDJSON: transcript, text, audio (streamed per sentence)
        │                    └─ DemoEchoProvider (local only)
        ▼
  playback AudioWorklet ─► AnalyserNode ─► volume ─► speakers
                               │
                               └─► lip-sync + waveform + halo (read every frame, no React re-renders)
```

- **One audio engine, one character system.** All three providers emit the same events: audio, interrupted, thinking, transcript, error. Speaking, listening and thinking come from real signals: playback start/end in the worklet, the socket state, and the VAD. Nothing is simulated.
- **Gemini Live.** The ephemeral token may only contain the setup fields named in its `fieldMask` (the API rejects anything else), so the server locks model, voice, persona and VAD, and the browser adds transcription, compression and resumption. Mic audio spoken while the socket is still connecting is buffered and sent once it is ready.
- **Gemini Live connection.** The browser connects straight to Google with a single-use ephemeral token. The token locks the model, voice, persona and VAD settings. Session resumption handles, `goAway`, exponential-backoff reconnects and context-window compression keep long chats alive.
- **Groq pipeline.** Groq offers no realtime WebSocket or ephemeral tokens, so its key stays on the server and each turn is one streamed HTTP request. The LLM output is split into sentences, and the first sentence is spoken while the model is still writing (pipelined TTS). The browser keeps the last 12 turns in memory and sends them with each request; the server stores nothing.
- **Speech for the Groq pipeline.** Groq's TTS (Orpheus) is English-only. In **Auto** mode the app uses streaming `gemini-3.8-flash-lite-tts` when a Gemini key exists (natural, multilingual, Hindi). Otherwise it uses Orpheus and asks the LLM to answer Hindi in Roman-script Hinglish so the voice can read it. You can pick the engine in Settings.
- **Voice clarity.** Model audio (24 kHz) is resampled to the device rate in an AudioWorklet with a windowed-sinc (Lanczos-4) filter, behind a 120 ms jitter buffer with 4 ms fades, so speech stays crisp and never clicks on network gaps or interruptions (about 30 dB cleaner than linear interpolation in the 3–9 kHz consonant range; see `tests/unit/playback-worklet.test.ts`).
- **Lip-sync.** Neither provider returns visemes. Leemo's mouth is driven every frame by formant-band analysis of the real playback signal, mapped to `open / wide / round` morph targets. It follows exactly what you hear and closes as soon as playback stops or is interrupted.
- **Interruptions.** Gemini's server VAD sends `interrupted`; the Groq pipeline uses the local VAD to abort the request. Either way the playback buffer is flushed instantly. An *echo guard* stops Leemo's own voice from triggering this on laptop speakers; turn it off with headphones for the fastest barge-in.

### Models (verified against provider docs, Dec 2026)

| Role | Default | Notes |
| --- | --- | --- |
| Gemini speech-to-speech | `gemini-4-live` | Native-audio Live model; fastest first audio in our tests (~0.4 s vs ~0.9 s for `gemini-3.8-live`); auto language detection incl. Hindi |
| Groq chat | `openai/gpt-oss-120b` | `reasoning_effort: low`, reasoning hidden. Llama models are Enterprise-only since Aug 2026 |
| Groq speech-to-text | `whisper-large-v3-turbo` | `verbose_json` plus a hallucination filter for silence |
| Groq TTS | `canopylabs/orpheus-v1-english` | English only, 200 chars/request. You may need to accept the model terms in the Groq console |
| Multilingual TTS | `gemini-3.8-flash-lite-tts` | Streams raw 24 kHz PCM; Hindi supported |

All of these can be overridden with environment variables (see `.env.example`).

---

## Security & privacy

- **API keys never reach the browser.**
  - Gemini: the server mints single-use [ephemeral tokens](https://ai.google.dev/gemini-api/docs/ephemeral-tokens) that expire with the session, with model and persona locked.
  - Groq: the browser only holds an HMAC-signed, expiring session token. All Groq calls are proxied by `/api/groq/turn`.
- **Abuse limits** (configurable):
  - New sessions per IP and globally.
  - Turns per minute and per session.
  - Maximum session length (15 min default).
  - Automatic hang-up after 3 quiet minutes.
  - Request-size caps.
- **Input validation:**
  - Every route checks the `Origin` and validates its input.
  - Strict JSON fields, a voice allow-list, size limits.
  - Audio must be 16 kHz mono WAV between 0.2 and 30 s.
  - History length and content are capped.
- **Nothing is stored.** No database, no logs of audio or transcripts. Only UI preferences are saved, in `localStorage`.
- **Headers:** a strict CSP (`connect-src` allows only the app and Gemini's WebSocket), `Permissions-Policy: microphone=(self)`, `frame-ancestors 'none'`, `nosniff`.
- **Permission flow:** a first-run dialog explains what is sent where before the browser's own permission prompt appears.

> **Note:** the free tiers of both providers may use data to improve their products. Use paid tiers for private deployments.

> **Rate-limit store:** the default store is in-memory, which is exact for a single Node process. On serverless or multi-instance hosting each instance counts separately. Plug a shared store (Redis, Upstash, Vercel KV) into `RateLimitStore` in [src/server/rate-limit.ts](src/server/rate-limit.ts) to make limits global.

---

## The character

[scripts/build-character.mjs](scripts/build-character.mjs) generates Leemo, an original stylized cat, procedurally:

- sculpted meshes with vertex-painted fur markings
- a skinned 6-bone tail
- eyelid, gaze, ear, arm and brow pivots
- mouth morph targets (`open`, `wide`, `round`, `smile`)

The script exports the model with three.js and compresses it with meshopt to `public/models/leemo.glb`.

```bash
npm run build:character     # regenerate the GLB
npm run inspect:character   # list nodes, morph targets and skins
```

Any artist-made rigged GLB can replace it if it uses the same node and morph-target names (documented at the top of the build script). Missing optional nodes are ignored.

Animation runs per frame in [src/components/scene/leemo-rig.ts](src/components/scene/leemo-rig.ts):
- **Always on:** breathing, natural blinks, gaze with head follow, and eye contact with your pointer.
- **Ambient motion:** ear twitches, a tail wave on the skinned bones, and a collar gem that glows with your voice and Leemo's.
- **State expressions:** idle (friendly), listening (curious), thinking (paw to chin), speaking (happy), disconnected (droopy).
- **Tap reactions:**

| Tap | Reaction |
| --- | --- |
| Head | Purring pat |
| Nose | Surprised boop |
| Ears | Flick |
| Belly | Giggle |
| Tail | Whip |
| Paws | High-five wave |
| Gem | Sparkle |

---

## Scripts & quality checks

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build / server |
| `npm run lint` | ESLint (Next.js + React Compiler rules) |
| `npm run typecheck` | Route type generation + `tsc --noEmit` |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright end-to-end tests (run `npm run build` first) |
| `npm run check` | lint + typecheck + unit tests |

**Unit tests** cover:
- PCM/WAV, VAD, echo guard and lip-sync DSP
- the sentence chunker and SSE/NDJSON parsing
- session tokens, rate limits, origin checks and input validation
- the Gemini token/TTS and Groq STT/chat/TTS clients
- the pipelined turn orchestration
- the Gemini Live protocol against a fake WebSocket (resumption, GoAway, fatal closes)
- the Groq client (barge-in, session refresh)
- the conversation state machine
- all API routes
- the rig's lip-sync and blink behaviour
- the GLB rig contract

**End-to-end tests** run real Chrome against the production build. A generated speech-like WAV plays as a fake microphone, and the AI providers are mocked at the network layer (`routeWebSocket` for Gemini Live), so no keys are needed. They cover:
- the mic permission flow, plus denied and missing-mic errors
- the echo-demo loop
- Gemini Live setup, 16 kHz streaming, playback, captions, interruption, and reconnect with resume
- the Groq turn flow
- provider switching
- offline state
- the no-WebGL fallback
- tap reactions
- responsive layouts at four sizes

By default the e2e tests use the installed Google Chrome. To use Playwright's bundled browser, run `npx playwright install chromium` and set `PW_CHANNEL=chromium`.

---

## Deployment

**Vercel**
1. Import the repo.
2. Add `GEMINI_API_KEY`, `GROQ_API_KEY` and `SESSION_SECRET`.
3. Deploy.

The page itself is prerendered static; the three API routes run on the Node runtime. `/api/groq/turn` streams for up to 60 s.

For the lowest latency, pick a US region close to the providers (e.g. `iad1`).

**Any Node host or container**

```bash
npm ci && npm run build
PORT=3000 GEMINI_API_KEY=… GROQ_API_KEY=… SESSION_SECRET=… npm start
```

Serve it over HTTPS (browsers only allow microphone access on secure origins). Make sure any proxy in front doesn't buffer `application/x-ndjson` responses; the route already sends `X-Accel-Buffering: no`.

---

## Troubleshooting

- **"Microphone blocked"**: allow the mic from the lock icon in the address bar, then press *Try again*.
- **Leemo interrupts itself on speakers**: keep *Echo guard* on (Settings → Microphone), or use headphones.
- **Groq TTS errors or `model_terms_required`**: accept the Orpheus model terms in the Groq console (https://console.groq.com/playground?model=canopylabs%2Forpheus-v1-english). Until then the app automatically uses the Gemini voice instead and shows a one-time notice.
- **Works locally but not on your hosting**: `.env` is never deployed. Add `GEMINI_API_KEY`, `GROQ_API_KEY` and `SESSION_SECRET` in your host's environment settings (e.g. Vercel → Project → Settings → Environment Variables) and redeploy. The provider picker shows "Not configured" when the server has no key. The free tier allows only about 100 TTS requests/day, so prefer the Gemini TTS engine (Auto does this when a Gemini key exists).
- **"AI quota exhausted"**: the provider's daily limit was reached. Switch provider in Settings or try later.
- **Low frame rate**: set Graphics to *Low* in Settings. *Auto* also lowers resolution by itself when the frame rate drops.

## Project structure

```
scripts/                  character generator + inspector
public/models/            leemo.glb (meshopt-compressed)
public/worklets/          capture + playback AudioWorklets
src/app/                  layout, page, API routes (providers, session, groq/turn)
src/components/hud/       header, mic button, waveform, volume, captions, settings, dialogs
src/components/scene/     R3F canvas, room, character + rig, sparkles
src/components/stage/     WebGL detection, lazy scene, 2D fallback
src/lib/audio/            audio engine, VAD, echo guard, lip-sync, PCM/WAV
src/lib/providers/        Gemini Live, Groq pipeline, Echo demo (shared interface)
src/lib/conversation/     conversation controller (state machine)
src/lib/character/        expressions, reactions, blink, shared animation signals
src/server/               env, security, rate limits, persona, Gemini/Groq clients, turn pipeline
src/store/                Zustand store (UI state + persisted preferences)
tests/unit, tests/e2e     Vitest and Playwright suites
```
