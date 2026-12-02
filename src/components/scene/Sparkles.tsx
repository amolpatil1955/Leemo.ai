'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { characterSignals } from '@/lib/character/signals';
import { radialGlowTexture } from './textures';

/** Small deterministic PRNG (keeps rendering pure and layouts stable). */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Floating dust / sparkles drifting up around Leemo (one draw call). */
export function Sparkles({ count }: { count: number }) {
  const points = useRef<THREE.Points>(null);
  const { geometry, speeds } = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const random = mulberry32(1337 + count);
    const palette = [new THREE.Color('#c4b5fd'), new THREE.Color('#67e8f9'), new THREE.Color('#f9a8d4'), new THREE.Color('#fde68a')];
    for (let i = 0; i < count; i++) {
      const r = 1.2 + random() * 3.8;
      const a = random() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = random() * 4.5;
      positions[i * 3 + 2] = Math.sin(a) * r - 1.2;
      const c = palette[i % palette.length];
      colors.set([c.r, c.g, c.b], i * 3);
      speeds[i] = 0.05 + random() * 0.12;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return { geometry, speeds };
  }, [count]);
  const texture = useMemo(() => radialGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)', 64), []);

  useFrame(({ clock }, dt) => {
    if (!points.current) return;
    const attr = points.current.geometry.getAttribute('position') as THREE.BufferAttribute;
    const boost = characterSignals.state === 'speaking' ? 1.8 : 1;
    for (let i = 0; i < count; i++) {
      let y = attr.getY(i) + speeds[i] * dt * boost;
      if (y > 4.6) y = 0.05;
      attr.setY(i, y);
      attr.setX(i, attr.getX(i) + Math.sin(clock.elapsedTime * 0.3 + i) * dt * 0.02);
    }
    attr.needsUpdate = true;
    points.current.rotation.y = clock.elapsedTime * 0.01;
  });

  return (
    <points ref={points} geometry={geometry}>
      <pointsMaterial
        size={0.07}
        map={texture}
        vertexColors
        transparent
        opacity={0.8}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        sizeAttenuation
        toneMapped={false}
      />
    </points>
  );
}
