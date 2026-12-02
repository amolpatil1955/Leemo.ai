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

export const PROFILES: Record<QualityTier, QualityProfile> = {
  high: { tier: 'high', maxDpr: 2, antialias: true, shadows: true, envMap: true, particles: 140, lampLight: true },
  medium: { tier: 'medium', maxDpr: 1.5, antialias: true, shadows: false, envMap: true, particles: 80, lampLight: true },
  low: { tier: 'low', maxDpr: 1, antialias: false, shadows: false, envMap: false, particles: 36, lampLight: false },
};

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
