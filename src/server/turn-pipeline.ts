import { int16ToBase64 } from '@/lib/audio/pcm';
import type { ChatMessage, TurnEvent } from '@/lib/protocol';
import { SpeechChunker } from '@/lib/text/speech-chunker';
import type { Transcript } from './groq';

export interface SpeechPiece {
  pcm: Int16Array;
  rate: number;
}

export interface PipelineDeps {
  transcribe(audio: Blob, signal: AbortSignal): Promise<Transcript>;
  chat(messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>, signal: AbortSignal): AsyncIterable<string>;
  /** Returns null when the chunk cannot be spoken (e.g. unsupported script). */
  speak(text: string, signal: AbortSignal): AsyncIterable<SpeechPiece> | null;
}

export interface TurnInput {
  audio: Blob;
  history: ChatMessage[];
  system: string;
  maxChunkChars: number;
  /** How many TTS requests may run ahead of playback. */
  lookahead?: number;
}

/** Buffers one TTS stream so it can be synthesized ahead of time but emitted in order. */
class SpeechTask {
  private readonly pieces: SpeechPiece[] = [];
  private done = false;
  private error: unknown = null;
  private wake: (() => void) | null = null;

  constructor(source: AsyncIterable<SpeechPiece>) {
    void this.run(source);
  }

  private async run(source: AsyncIterable<SpeechPiece>) {
    try {
      for await (const piece of source) {
        this.pieces.push(piece);
        this.notify();
      }
    } catch (error) {
      this.error = error;
    } finally {
      this.done = true;
      this.notify();
    }
  }

  private notify() {
    const wake = this.wake;
    this.wake = null;
    wake?.();
  }

  async *drain(): AsyncGenerator<SpeechPiece> {
    let i = 0;
    for (;;) {
      while (i < this.pieces.length) yield this.pieces[i++];
      if (this.done) {
        if (this.error) throw this.error;
        return;
      }
      await new Promise<void>((resolve) => (this.wake = resolve));
    }
  }
}

const MAX_PIECE_SECONDS = 0.5;

function* splitPiece(piece: SpeechPiece): Generator<SpeechPiece> {
  const size = Math.max(1, Math.round(piece.rate * MAX_PIECE_SECONDS));
  for (let i = 0; i < piece.pcm.length; i += size) yield { pcm: piece.pcm.subarray(i, i + size), rate: piece.rate };
}

/**
 * STT -> streamed LLM -> chunked, pipelined TTS. Emits TurnEvents in order.
 * Returns the assistant text that was generated.
 */
export async function runTurn(input: TurnInput, deps: PipelineDeps, emit: (event: TurnEvent) => void, signal: AbortSignal): Promise<string> {
  const t0 = Date.now();
  const timings: Record<string, number> = {};

  const transcript = await deps.transcribe(input.audio, signal);
  timings.sttMs = Date.now() - t0;
  if (transcript.likelyNoSpeech || !transcript.text) {
    emit({ t: 'empty' });
    return '';
  }
  emit({ t: 'transcript', text: transcript.text, language: transcript.language });

  const messages = [
    { role: 'system' as const, content: input.system },
    ...input.history.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user' as const, content: transcript.text },
  ];

  const chunker = new SpeechChunker({ maxChars: input.maxChunkChars });
  const lookahead = Math.max(1, input.lookahead ?? 2);
  const texts: string[] = [];
  const tasks: Array<SpeechTask | null> = [];
  let started = 0;
  let consumed = 0;
  let llmDone = false;
  let fullText = '';
  let wakeConsumer: (() => void) | null = null;
  let noticeSent = false;

  const kick = () => {
    const wake = wakeConsumer;
    wakeConsumer = null;
    wake?.();
  };
  const startMore = () => {
    while (started < texts.length && started - consumed < lookahead) {
      const source = deps.speak(texts[started], signal);
      tasks[started] = source ? new SpeechTask(source) : null;
      started++;
    }
  };

  const producer = (async () => {
    try {
      for await (const delta of deps.chat(messages, signal)) {
        if (timings.firstTokenMs === undefined) timings.firstTokenMs = Date.now() - t0;
        fullText += delta;
        emit({ t: 'text', delta });
        for (const chunk of chunker.push(delta)) texts.push(chunk);
        startMore();
        kick();
      }
      for (const chunk of chunker.flush()) texts.push(chunk);
      startMore();
    } finally {
      llmDone = true;
      kick();
    }
  })();

  const consumer = (async () => {
    for (;;) {
      if (signal.aborted) return;
      if (consumed >= started) {
        if (llmDone && consumed >= texts.length) return;
        await new Promise<void>((resolve) => {
          wakeConsumer = resolve;
        });
        continue;
      }
      const task = tasks[consumed];
      try {
        if (task) {
          for await (const piece of task.drain()) {
            if (signal.aborted) return;
            if (timings.firstAudioMs === undefined) timings.firstAudioMs = Date.now() - t0;
            for (const part of splitPiece(piece)) emit({ t: 'audio', rate: part.rate, data: int16ToBase64(part.pcm) });
          }
        } else if (!noticeSent) {
          noticeSent = true;
          emit({ t: 'notice', message: 'Part of this reply could not be spoken with the selected voice engine.' });
        }
      } catch (error) {
        if (signal.aborted) return;
        if (!noticeSent) {
          noticeSent = true;
          emit({ t: 'notice', message: `Speech synthesis failed for part of the reply (${(error as Error).message}).` });
        }
      }
      tasks[consumed] = null;
      consumed++;
      startMore();
    }
  })();

  await Promise.all([producer, consumer]);
  timings.totalMs = Date.now() - t0;
  emit({ t: 'done', text: fullText.trim(), timings });
  return fullText.trim();
}
