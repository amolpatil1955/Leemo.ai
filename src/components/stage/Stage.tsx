'use client';

import dynamic from 'next/dynamic';
import { Component, useState, useSyncExternalStore, type ReactNode } from 'react';
import { detectTier, detectWebGL, readDeviceHints, resolveProfile } from '@/lib/device/quality';
import { useAppStore } from '@/store/app-store';
import { FallbackCat } from './FallbackCat';

function StageLoading() {
  return (
    <div className="absolute inset-0 grid place-items-center pb-36" aria-hidden="true">
      <div className="relative h-56 w-56">
        <div className="absolute inset-0 animate-breathe rounded-full bg-[radial-gradient(circle,rgba(167,139,250,0.45),transparent_65%)] blur-xl" />
        <div className="absolute inset-10 animate-pulse rounded-full bg-[radial-gradient(circle,rgba(244,197,132,0.35),transparent_70%)]" />
      </div>
    </div>
  );
}

// The 3D scene (three.js + R3F + character) is code-split and only loaded in the browser.
const SceneCanvas = dynamic(() => import('../scene/SceneCanvas'), { ssr: false, loading: StageLoading });

class SceneErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('[leemo] 3D scene failed, using 2D fallback', error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const noopSubscribe = () => () => {};

interface Capabilities {
  webgl: boolean;
  tier: ReturnType<typeof detectTier>;
  reducedMotion: boolean;
}

let capabilities: Capabilities | null = null;
function readCapabilities(): Capabilities {
  if (!capabilities) {
    const hints = readDeviceHints();
    capabilities = { webgl: detectWebGL(), tier: detectTier(hints), reducedMotion: hints.reducedMotion };
  }
  return capabilities;
}

export function Stage() {
  const caps = useSyncExternalStore(noopSubscribe, readCapabilities, () => null);
  const quality = useAppStore((s) => s.settings.quality);
  const [contextLost, setContextLost] = useState(false);

  if (!caps) return <StageLoading />;
  if (!caps.webgl) return <FallbackCat reason="3D is unavailable on this device — showing the lite Leemo." />;
  if (contextLost) return <FallbackCat reason="Graphics were reset — showing the lite Leemo." />;

  const profile = resolveProfile(quality, caps.tier, caps.reducedMotion);
  return (
    <SceneErrorBoundary fallback={<FallbackCat reason="3D failed to load — showing the lite Leemo." />}>
      <SceneCanvas profile={profile} autoQuality={quality === 'auto'} onContextLost={() => setContextLost(true)} />
    </SceneErrorBoundary>
  );
}
