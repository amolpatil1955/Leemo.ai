'use client';

import dynamic from 'next/dynamic';
import { Component, useState, useSyncExternalStore, type ReactNode } from 'react';
import { detectTier, detectWebGL, readDeviceHints, resolveProfile } from '@/lib/device/quality';
import { useAppStore } from '@/store/app-store';
import { FallbackCat } from './FallbackCat';

function StageLoading() {
  return (
    <div className="absolute inset-0 grid place-items-center" aria-hidden="true">
      <div className="flex flex-col items-center gap-3">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-border border-t-brand" />
        <span className="text-xs text-muted-foreground">Loading Leemo…</span>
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
