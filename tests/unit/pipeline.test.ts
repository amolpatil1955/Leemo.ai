import { describe, expect, it } from 'vitest';
import { base64ToInt16 } from '@/lib/audio/pcm';
import type { TurnEvent } from '@/lib/protocol';
import { runTurn, type PipelineDeps, type SpeechPiece } from '@/server/turn-pipeline';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function deps(overrides: Partial<PipelineDeps> = {}, log: string[] = []): PipelineDeps {
  let secondDone: () => void = () => {};
  const second = new Promise<void>((resolve) => (secondDone = resolve));
  return {
    transcribe: async () => ({ text: 'Tell me a joke', language: 'en', likelyNoSpeech: false }),
    chat: async function* () {
      for (const d of ['Why did the cat ', 'sit on the computer? ', 'To keep an eye ', 'on the mouse!']) {
        await delay(2);
        yield d;
      }
    },
    speak: (text) => {
      log.push(`start:${text}`);
      return (async function* (): AsyncGenerator<SpeechPiece> {
        // The first sentence finishes synthesizing *after* the second, to prove ordering is preserved.
        if (text.startsWith('Why')) await second;
        log.push(`done:${text}`);
        if (!text.startsWith('Why')) secondDone();
        yield { pcm: new Int16Array(text.length).fill(text.length), rate: 24000 };
      })();
    },
    ...overrides,
  };
}

async function run(d: PipelineDeps) {
  const events: TurnEvent[] = [];
  const text = await runTurn(
    { audio: new Blob([]), history: [], system: 'sys', maxChunkChars: 200 },
    d,
    (e) => events.push(e),
    new AbortController().signal,
  );
  return { events, text };
}

describe('Groq turn pipeline', () => {
  it('streams transcript, text and in-order audio, then done', async () => {
    const log: string[] = [];
    const { events, text } = await run(deps({}, log));
    expect(text).toBe('Why did the cat sit on the computer? To keep an eye on the mouse!');
    expect(events[0]).toEqual({ t: 'transcript', text: 'Tell me a joke', language: 'en' });
    const audio = events.filter((e) => e.t === 'audio') as Extract<TurnEvent, { t: 'audio' }>[];
    expect(audio).toHaveLength(2);
    // First sentence audio is emitted first even though it finished synthesizing last.
    expect(base64ToInt16(audio[0].data)[0]).toBe('Why did the cat sit on the computer?'.length);
    expect(log.indexOf('done:To keep an eye on the mouse!')).toBeLessThan(log.indexOf('done:Why did the cat sit on the computer?'));
    const done = events.at(-1);
    expect(done?.t).toBe('done');
  });

  it('starts speaking before the LLM has finished (pipelining)', async () => {
    const order: string[] = [];
    await run(
      deps({
        chat: async function* () {
          yield 'First sentence here. ';
          await delay(30);
          order.push('llm-end');
          yield 'Second one.';
        },
        speak: (text) => {
          order.push(`tts:${text}`);
          return (async function* () {
            yield { pcm: new Int16Array(4), rate: 24000 };
          })();
        },
      }),
    );
    expect(order.indexOf('tts:First sentence here.')).toBeLessThan(order.indexOf('llm-end'));
  });

  it('reports empty turns when no speech was detected', async () => {
    const { events } = await run(deps({ transcribe: async () => ({ text: 'Thank you.', likelyNoSpeech: true }) }));
    expect(events).toEqual([{ t: 'empty' }]);
  });

  it('keeps going with a notice when TTS fails for a chunk', async () => {
    const { events } = await run(
      deps({
        speak: (text) =>
          (async function* () {
            if (text.startsWith('Why')) throw new Error('boom');
            yield { pcm: new Int16Array(4), rate: 24000 };
          })(),
      }),
    );
    expect(events.some((e) => e.t === 'notice')).toBe(true);
    expect(events.filter((e) => e.t === 'audio')).toHaveLength(1);
    expect(events.at(-1)?.t).toBe('done');
  });

  it('emits a notice when a chunk cannot be voiced (unsupported script)', async () => {
    const { events } = await run(deps({ speak: () => null }));
    expect(events.filter((e) => e.t === 'notice')).toHaveLength(1);
  });

  it('stops emitting audio after abort (barge-in)', async () => {
    const controller = new AbortController();
    const events: TurnEvent[] = [];
    const promise = runTurn(
      { audio: new Blob([]), history: [], system: 's', maxChunkChars: 200 },
      deps({
        speak: () =>
          (async function* () {
            controller.abort();
            yield { pcm: new Int16Array(4), rate: 24000 };
          })(),
      }),
      (e) => events.push(e),
      controller.signal,
    );
    await promise.catch(() => {});
    expect(events.filter((e) => e.t === 'audio')).toHaveLength(0);
  });

  it('splits long audio into small pieces for progressive playback', async () => {
    const { events } = await run(
      deps({
        chat: async function* () {
          yield 'One.';
        },
        speak: () =>
          (async function* () {
            yield { pcm: new Int16Array(24000 * 2), rate: 24000 };
          })(),
      }),
    );
    expect(events.filter((e) => e.t === 'audio')).toHaveLength(4);
  });
});
