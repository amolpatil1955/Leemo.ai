'use client';

import { Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { characterSignals } from '@/lib/character/signals';
import { minDpr, type QualityProfile } from '@/lib/device/quality';
import { LeemoCharacter } from './LeemoCharacter';
import { Room, STUDIO_BG } from './Room';

const FOV = 30;
/** World-space box Leemo (with pedestal) occupies. */
const SUBJECT = { height: 2.55, width: 2.4, centerY: 1.3 };

/**
 * Frames Leemo in the screen area left free by the floating HUD panels
 * (top bar, side panel, control dock), on any aspect ratio, with gentle
 * pointer parallax. Uses a view offset so the projection stays undistorted.
 */
function CameraRig() {
  const target = useRef(new THREE.Vector3(0, SUBJECT.centerY, 0));
  const offset = useRef({ x: 0, y: 0 });

  useFrame(({ camera, size }, dt) => {
    const cam = camera as THREE.PerspectiveCamera;
    const { top, right, bottom } = characterSignals.viewport;
    const freeW = Math.max(160, size.width - right);
    const freeH = Math.max(160, size.height - top - bottom);
    const portrait = freeW / freeH < 0.8;
    const tanV = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const tanH = tanV * (size.width / Math.max(1, size.height));
    const fillH = portrait ? 0.64 : 0.7;
    const fillW = portrait ? 0.88 : 0.6;
    // Distance at which the subject fills the given fraction of the *free* area.
    const dist = Math.max(
      (SUBJECT.height * size.height) / (fillH * freeH * 2 * tanV),
      (SUBJECT.width * size.width) / (fillW * freeW * 2 * tanH),
    );

    const k = 1 - Math.exp(-dt * 3);
    offset.current.x += (right / 2 - offset.current.x) * k;
    // Centre in the free area, lifted a little to leave room for the bottom overlays.
    offset.current.y += ((bottom - top) / 2 + freeH * 0.07 - offset.current.y) * k;
    cam.setViewOffset(size.width, size.height, offset.current.x, offset.current.y, size.width, size.height);

    const px = characterSignals.pointer.x;
    const py = characterSignals.pointer.y;
    const kp = 1 - Math.exp(-dt * 2.5);
    cam.position.x += (px * 0.16 - cam.position.x) * kp;
    cam.position.y += (SUBJECT.centerY + 0.28 + py * 0.07 - cam.position.y) * kp;
    cam.position.z += (dist - cam.position.z) * kp;
    target.current.y += (SUBJECT.centerY - target.current.y) * kp;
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
  const floor = typeof window === 'undefined' ? 1 : minDpr(window.devicePixelRatio);

  useFrame((_, dt) => {
    if (!enabled) return;
    const s = stats.current;
    s.frames++;
    s.time += dt;
    if (s.time < 2.5) return;
    const fps = s.frames / s.time;
    s.frames = 0;
    s.time = 0;
    // Never drop below a sharp floor: blurry/pixelated edges look broken.
    if (fps < 40 && s.dpr > floor) {
      s.dpr = Math.max(floor, s.dpr - 0.25);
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
      className="!absolute inset-0"
      dpr={[typeof window === 'undefined' ? 1 : minDpr(window.devicePixelRatio), profile.maxDpr]}
      shadows={profile.shadows ? 'percentage' : false}
      camera={{ fov: FOV, position: [0, 1.8, 9], near: 0.5, far: 40 }}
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
