'use client';

import { Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { characterSignals } from '@/lib/character/signals';
import type { QualityProfile } from '@/lib/device/quality';
import { LeemoCharacter } from './LeemoCharacter';
import { Room, STUDIO_BG } from './Room';

const FOV = 30;
/** World-space box Leemo (with pedestal) occupies. */
const SUBJECT = { height: 2.55, width: 2.4, centerY: 1.3 };

/** Frames Leemo responsively (portrait phones to ultrawide) with gentle pointer parallax. */
function CameraRig() {
  const target = useRef(new THREE.Vector3(0, SUBJECT.centerY, 0));

  useFrame(({ camera, size }, dt) => {
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(1, size.height);
    const portrait = aspect < 0.8;
    const vHalf = THREE.MathUtils.degToRad(FOV / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * aspect);
    // The control bar lives outside the canvas; leave a little room for the overlays.
    const fillH = portrait ? 0.6 : 0.7;
    const fillW = portrait ? 0.9 : 0.62;
    const dist = Math.max(SUBJECT.height / fillH / (2 * Math.tan(vHalf)), SUBJECT.width / fillW / (2 * Math.tan(hHalf)));
    const visibleH = 2 * dist * Math.tan(vHalf);
    // Nudge the subject up so bottom overlays (tagline, subtitles) never cover it.
    const lookY = SUBJECT.centerY - visibleH * 0.06;

    const px = characterSignals.pointer.x;
    const py = characterSignals.pointer.y;
    const k = 1 - Math.exp(-dt * 2.5);
    cam.position.x += (px * 0.18 - cam.position.x) * k;
    cam.position.y += (lookY + 0.3 + py * 0.08 - cam.position.y) * k;
    cam.position.z += (dist - cam.position.z) * k;
    target.current.y += (lookY - target.current.y) * k;
    cam.lookAt(target.current);
  });
  return null;
}

/** Image-based lighting from a procedural room (no HDR download). */
function Environment({ enabled }: { enabled: boolean }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    if (!enabled) return;
    const { gl, scene } = get();
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.3;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [enabled, get]);
  return null;
}

/** Drops resolution when the frame rate suffers (auto quality only). */
function PerformanceGovernor({ enabled, maxDpr }: { enabled: boolean; maxDpr: number }) {
  const setDpr = useThree((s) => s.setDpr);
  const stats = useRef({ frames: 0, time: 0, dpr: Math.min(maxDpr, typeof window === 'undefined' ? 1 : window.devicePixelRatio) });

  useFrame((_, dt) => {
    if (!enabled) return;
    const s = stats.current;
    s.frames++;
    s.time += dt;
    if (s.time < 2.5) return;
    const fps = s.frames / s.time;
    s.frames = 0;
    s.time = 0;
    if (fps < 42 && s.dpr > 1) {
      s.dpr = Math.max(1, s.dpr - 0.25);
      setDpr(s.dpr);
    }
  });
  return null;
}

function Lights({ profile }: { profile: QualityProfile }) {
  return (
    <>
      <hemisphereLight args={['#dfe3ff', '#16161c', 0.55]} />
      <directionalLight
        position={[-2.5, 4.5, 4]}
        intensity={2.3}
        color="#fff4ea"
        castShadow={profile.shadows}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-2.5}
        shadow-camera-right={2.5}
        shadow-camera-top={3}
        shadow-camera-bottom={-1}
        shadow-camera-near={1}
        shadow-camera-far={14}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      {/* Cool rim lights separate Leemo from the dark backdrop. */}
      <directionalLight position={[3, 3, -3]} intensity={2.2} color="#9fb4ff" />
      <directionalLight position={[-3.5, 2.5, -2.5]} intensity={1.4} color="#b9aaff" />
      <pointLight position={[0, 1.3, 3.2]} intensity={0.8} color="#ffffff" distance={9} decay={1.5} />
    </>
  );
}

export default function SceneCanvas({
  profile,
  autoQuality,
  onContextLost,
}: {
  profile: QualityProfile;
  autoQuality: boolean;
  onContextLost: () => void;
}) {
  // Eye contact: Leemo follows the pointer anywhere on the page.
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      characterSignals.pointer = {
        x: (event.clientX / window.innerWidth) * 2 - 1,
        y: -((event.clientY / window.innerHeight) * 2 - 1),
        at: performance.now(),
      };
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  return (
    <Canvas
      key={`${profile.antialias}`}
      className="!absolute inset-0"
      dpr={[1, profile.maxDpr]}
      shadows={profile.shadows ? 'percentage' : false}
      camera={{ fov: FOV, position: [0, 1.8, 9], near: 0.1, far: 60 }}
      gl={{ antialias: profile.antialias, powerPreference: 'high-performance', alpha: false, stencil: false }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.0;
        gl.domElement.addEventListener('webglcontextlost', (event) => {
          event.preventDefault();
          onContextLost();
        });
      }}
      aria-label="Leemo, your AI companion"
    >
      <color attach="background" args={[STUDIO_BG]} />
      <fog attach="fog" args={[STUDIO_BG, 7, 17]} />
      <Lights profile={profile} />
      <Environment enabled={profile.envMap} />
      <Room profile={profile} />
      <Suspense fallback={null}>
        <LeemoCharacter shadows={profile.shadows} />
      </Suspense>
      <CameraRig />
      <PerformanceGovernor enabled={autoQuality} maxDpr={profile.maxDpr} />
    </Canvas>
  );
}
