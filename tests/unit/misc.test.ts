import { describe, expect, it } from 'vitest';
import { AppError, codeFromStatus, describeError, micErrorFrom, type ErrorCode } from '@/lib/errors';
import { PROFILES, detectTier, resolveProfile } from '@/lib/device/quality';
import { backoffDelay } from '@/lib/providers/backoff';

describe('microphone errors', () => {
  it.each([
    ['NotAllowedError', 'mic-denied'],
    ['SecurityError', 'mic-denied'],
    ['NotFoundError', 'mic-not-found'],
    ['OverconstrainedError', 'mic-not-found'],
    ['NotReadableError', 'mic-busy'],
    ['TypeError', 'mic-unsupported'],
    ['WeirdError', 'audio-init'],
  ])('%s -> %s', (name, code) => {
    expect(micErrorFrom(Object.assign(new Error('x'), { name })).code).toBe(code);
  });

  it('keeps AppErrors as-is and maps HTTP statuses', () => {
    const e = new AppError('insecure-context');
    expect(micErrorFrom(e)).toBe(e);
    expect(codeFromStatus(429)).toBe('rate-limited');
    expect(codeFromStatus(503)).toBe('provider-unconfigured');
    expect(codeFromStatus(500)).toBe('upstream');
  });

  it('has a friendly description for every error code', () => {
    const codes: ErrorCode[] = ['mic-denied', 'offline', 'quota', 'session-limit', 'idle-timeout', 'unknown'];
    for (const code of codes) {
      const d = describeError(code);
      expect(d.title.length).toBeGreaterThan(3);
      expect(d.message.length).toBeGreaterThan(10);
    }
  });
});

describe('adaptive graphics quality', () => {
  it('picks a tier from device hints', () => {
    expect(detectTier({ cores: 16, memoryGb: 16, mobile: false, reducedMotion: false, saveData: false })).toBe('high');
    expect(detectTier({ cores: 4, memoryGb: 8, mobile: false, reducedMotion: false, saveData: false })).toBe('medium');
    expect(detectTier({ cores: 8, memoryGb: 8, mobile: true, reducedMotion: false, saveData: false })).toBe('medium');
    expect(detectTier({ cores: 4, memoryGb: 3, mobile: true, reducedMotion: false, saveData: false })).toBe('low');
    expect(detectTier({ cores: 2, mobile: false, reducedMotion: false, saveData: false })).toBe('low');
    expect(detectTier({ cores: 16, memoryGb: 16, mobile: false, reducedMotion: false, saveData: true })).toBe('low');
  });

  it('respects manual overrides and reduced motion', () => {
    expect(resolveProfile('low', 'high')).toEqual(PROFILES.low);
    expect(resolveProfile('auto', 'high').shadows).toBe(true);
    expect(resolveProfile('high', 'low', true).particles).toBeLessThan(PROFILES.high.particles);
  });
});

describe('reconnect backoff', () => {
  it('grows exponentially with jitter and a cap', () => {
    const fixed = () => 0.5;
    expect(backoffDelay(1, 500, 8000, fixed)).toBe(500);
    expect(backoffDelay(2, 500, 8000, fixed)).toBe(1000);
    expect(backoffDelay(4, 500, 8000, fixed)).toBe(4000);
    expect(backoffDelay(9, 500, 8000, fixed)).toBe(8000);
    expect(backoffDelay(1, 500, 8000, () => 0)).toBe(400);
  });
});
