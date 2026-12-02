import { describe, expect, it } from 'vitest';
import { SpeechChunker, hasDevanagari, sanitizeForSpeech } from '@/lib/text/speech-chunker';
import { readNdjson, readSse } from '@/lib/text/streams';
import { collect, streamOf } from './helpers';

describe('speech chunker', () => {
  it('splits streamed text into sentences', () => {
    const c = new SpeechChunker({ maxChars: 200, firstClauseMin: 1000 });
    const out = [...c.push('Hello there, friend! How'), ...c.push(' are you today? I am'), ...c.push(' great.'), ...c.flush()];
    expect(out).toEqual(['Hello there, friend!', 'How are you today?', 'I am great.']);
  });

  it('breaks the first chunk early at a clause for fast time-to-first-audio', () => {
    const c = new SpeechChunker({ firstClauseMin: 20 });
    const out = c.push('Well, that is a really interesting question, and I love it');
    expect(out[0]).toBe('Well, that is a really interesting question,');
  });

  it('handles the Devanagari danda and Hinglish', () => {
    const c = new SpeechChunker();
    const out = [...c.push('नमस्ते दोस्त! आज आप कैसे हैं। '), ...c.push('Main theek hoon, thanks!'), ...c.flush()];
    expect(out).toEqual(['नमस्ते दोस्त!', 'आज आप कैसे हैं।', 'Main theek hoon, thanks!']);
  });

  it('never exceeds maxChars (Groq Orpheus limit)', () => {
    const c = new SpeechChunker({ maxChars: 60 });
    const long = 'word '.repeat(60);
    const out = [...c.push(long), ...c.flush()];
    expect(out.length).toBeGreaterThan(3);
    for (const chunk of out) expect(chunk.length).toBeLessThanOrEqual(60);
  });

  it('does not split decimals mid-stream', () => {
    const c = new SpeechChunker({ firstClauseMin: 1000 });
    expect(c.push('Pi is about 3.')).toEqual([]);
    expect([...c.push('14 which is neat. '), ...c.flush()]).toEqual(['Pi is about 3.14 which is neat.']);
  });

  it('strips markdown, emoji and urls', () => {
    expect(sanitizeForSpeech('**Hi** there 😺 see https://x.y/z `code`')).toBe('Hi there see code');
    expect(hasDevanagari('kya haal')).toBe(false);
    expect(hasDevanagari('क्या हाल')).toBe(true);
  });
});

describe('stream parsers', () => {
  it('parses SSE across chunk boundaries, CRLF and comments', async () => {
    const events = await collect(readSse(streamOf([': ping\r\n', 'data: {"a":', '1}\r\n\r\nevent: x\ndata: line1\ndata: line2\n\n', 'data: [DONE]\n\n'])));
    expect(events).toEqual([
      { event: 'message', data: '{"a":1}' },
      { event: 'x', data: 'line1\nline2' },
      { event: 'message', data: '[DONE]' },
    ]);
  });

  it('parses NDJSON and skips malformed lines', async () => {
    const items = await collect(readNdjson(streamOf(['{"t":"a"}\n{"t":', '"b"}\nnot json\n', '{"t":"c"}'])));
    expect(items).toEqual([{ t: 'a' }, { t: 'b' }, { t: 'c' }]);
  });
});
