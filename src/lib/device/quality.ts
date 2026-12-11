import type { QualityLevel } from '@/lib/config';

export type QualityTier = 'high' | 'medium' | 'low';

export interface QualityProfile {
  tier: QualityTier;
  maxDpr: number;
  antialias: boolean;
  shadows: boolean;
  envMap: boolean;
  particles: number;
  lampLight: boolean;
}

/**
 * Anti-aliasing is always on and resolution never drops to 1x on high-DPI
 * screens (that is what made edges look broken/pixelated on phones). Lower
 * tiers save GPU time by dropping shadows and reflections instead.
 */
export const PROFILES: Record<QualityTier, QualityProfile> = {
  high: { tier: 'high', maxDpr: 2, antialias: true, shadows: true, envMap: true, particles: 0, lampLight: true },
  medium: { tier: 'medium', maxDpr: 2, antialias: true, shadows: false, envMap: true, particles: 0, lampLight: true },
  low: { tier: 'low', maxDpr: 1.75, antialias: true, shadows: false, envMap: false, particles: 0, lampLight: false },
};

/** Lowest pixel ratio the adaptive governor may use on this screen. */
export function minDpr(devicePixelRatio: number): number {
  return Math.min(devicePixelRatio, 1.5);
}

interface DeviceHints {
  cores?: number;
  memoryGb?: number;
  mobile: boolean;
  reducedMotion: boolean;
  saveData: boolean;
}

/** Heuristic GPU/CPU tier from what the browser exposes. */
export function detectTier(hints: DeviceHints): QualityTier {
  if (hints.saveData) return 'low';
  const cores = hints.cores ?? 4;
  const memory = hints.memoryGb ?? 4;
  if (cores <= 2 || memory <= 2) return 'low';
  if (hints.mobile) return cores >= 8 && memory >= 6 ? 'medium' : 'low';
  if (cores >= 8 && memory >= 8) return 'high';
  return 'medium';
}

export function readDeviceHints(): DeviceHints {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return {
    cores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory,
    mobile: /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent) || window.matchMedia('(pointer: coarse)').matches,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    saveData: !!nav.connection?.saveData,
  };
}

export function resolveProfile(level: QualityLevel, detected: QualityTier, reducedMotion = false): QualityProfile {
  const tier: QualityTier = level === 'auto' ? detected : level;
  const profile = { ...PROFILES[tier] };
  if (reducedMotion) profile.particles = Math.round(profile.particles / 3);
  return profile;
}

let webglCache: boolean | null = null;

export function detectWebGL(): boolean {
  if (webglCache !== null) return webglCache;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    webglCache = !!gl;
    (gl as WebGLRenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webglCache = false;
  }
  return webglCache;
}
