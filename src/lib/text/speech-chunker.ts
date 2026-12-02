/**
 * Splits streamed LLM text into speakable chunks so text-to-speech can start
 * on the first sentence while the model is still writing the rest.
 *
 * - Sentence ends: . ! ? … and the Devanagari danda (। ॥), plus newlines.
 * - The first chunk may break early at a comma to cut time-to-first-audio.
 * - Chunks never exceed `maxChars` (Groq Orpheus accepts 200 characters).
 */
export interface ChunkerOptions {
  maxChars: number;
  /** Minimum length before the first chunk may break at a comma. */
  firstClauseMin: number;
  /** Chunks shorter than this are merged with the next sentence. */
  minChars: number;
}

const DEFAULTS: ChunkerOptions = { maxChars: 200, firstClauseMin: 28, minChars: 12 };

const SENTENCE_END = /([.!?…।॥]+["')\]]*)(\s+|$)|\n+/g;

export class SpeechChunker {
  private buffer = '';
  private emitted = 0;
  private readonly options: ChunkerOptions;

  constructor(options: Partial<ChunkerOptions> = {}) {
    this.options = { ...DEFAULTS, ...options };
  }

  /** Feed a text delta; returns chunks that are complete. */
  push(delta: string): string[] {
    this.buffer += delta;
    const out: string[] = [];
    for (;;) {
      const chunk = this.take(false);
      if (!chunk) break;
      out.push(chunk);
    }
    return out;
  }

  /** Returns whatever is left (call when the stream ends). */
  flush(): string[] {
    const out: string[] = [];
    for (;;) {
      const chunk = this.take(true);
      if (!chunk) break;
      out.push(chunk);
    }
    return out;
  }

  private take(final: boolean): string | null {
    const text = this.buffer;
    if (!text.trim()) {
      if (final) this.buffer = '';
      return null;
    }
    const { maxChars, firstClauseMin, minChars } = this.options;

    let cut = -1;
    SENTENCE_END.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = SENTENCE_END.exec(text))) {
      const end = match.index + match[0].length;
      // "3." at the very end of the buffer may be a decimal that is still streaming.
      if (!final && match[2] === '' && match[1] === '.' && /\d$/.test(text.slice(0, match.index))) break;
      if (text.slice(0, end).trim().length >= minChars || final) {
        cut = end;
        break;
      }
    }

    if (cut < 0 && this.emitted === 0) {
      const clause = /[,;:—،]\s/g;
      let m: RegExpExecArray | null;
      while ((m = clause.exec(text))) {
        if (m.index >= firstClauseMin) {
          cut = m.index + 2;
          break;
        }
      }
    }

    if (cut < 0 && text.length > maxChars) {
      const space = text.lastIndexOf(' ', maxChars);
      cut = space > maxChars / 3 ? space + 1 : maxChars;
    }

    if (cut < 0) {
      if (!final) return null;
      cut = text.length;
    }

    let chunk = text.slice(0, cut);
    if (chunk.length > maxChars) {
      const space = chunk.lastIndexOf(' ', maxChars);
      cut = space > maxChars / 3 ? space + 1 : maxChars;
      chunk = text.slice(0, cut);
    }
    this.buffer = text.slice(cut);
    const cleaned = sanitizeForSpeech(chunk);
    if (!cleaned) return this.take(final);
    this.emitted++;
    return cleaned;
  }
}

/** Strips markdown, emoji and URLs that would be read out awkwardly. */
export function sanitizeForSpeech(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>~|]+/g, '')
    .replace(/\[(.*?)\]\((.*?)\)/g, '$1')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const DEVANAGARI = /[ऀ-ॿ]/;

export function hasDevanagari(text: string): boolean {
  return DEVANAGARI.test(text);
}
