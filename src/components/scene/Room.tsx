'use client';

import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getAudioEngine } from '@/lib/audio/audio-engine';
import { characterSignals } from '@/lib/character/signals';
import type { QualityProfile } from '@/lib/device/quality';
import type { ConversationState } from '@/store/app-store';
import { contactShadowTexture, radialGlowTexture, rugTexture } from './textures';

export const CUSHION_TOP = 0.3;

const HALO: Record<ConversationState, THREE.Color> = {
  idle: new THREE.Color('#8b5cf6'),
  connecting: new THREE.Color('#6366f1'),
  listening: new THREE.Color('#22d3ee'),
  thinking: new THREE.Color('#c084fc'),
  speaking: new THREE.Color('#f472b6'),
  disconnected: new THREE.Color('#475569'),
};

const wallVertex = /* glsl */ `
  varying vec3 vPos;
  void main() {
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const wallFragment = /* glsl */ `
  varying vec3 vPos;
  uniform float uTime;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    float h = clamp((vPos.y + 3.5) / 7.0, 0.0, 1.0);
    vec3 bottom = vec3(0.10, 0.07, 0.26);
    vec3 top = vec3(0.035, 0.03, 0.12);
    vec3 col = mix(bottom, top, smoothstep(0.0, 0.85, h));
    // soft colored light pools
    float ang = atan(vPos.x, vPos.z);
    col += vec3(0.22, 0.12, 0.45) * exp(-pow((ang - 3.14159) * 1.4, 2.0)) * (1.0 - h) * 0.55;
    col += vec3(0.05, 0.18, 0.35) * exp(-pow((ang - 2.2) * 2.2, 2.0)) * 0.35;
    col += vec3(0.30, 0.08, 0.25) * exp(-pow((ang + 2.3) * 2.2, 2.0)) * 0.25;
    // faint dotted pattern
    vec2 grid = vec2(ang * 24.0, vPos.y * 4.0);
    vec2 cell = fract(grid) - 0.5;
    float dots = smoothstep(0.08, 0.0, length(cell)) * 0.05 * (1.0 - h);
    col += vec3(0.6, 0.55, 1.0) * dots;
    // twinkles high up
    vec2 starCell = grid * 3.0;
    float star = step(0.9965, hash(floor(starCell))) * smoothstep(0.3, 0.0, length(fract(starCell) - 0.5)) * smoothstep(0.45, 0.9, h);
    col += vec3(0.8, 0.85, 1.0) * star * (0.5 + 0.5 * sin(uTime * 2.0 + hash(floor(grid)) * 6.28));
    gl_FragColor = vec4(col, 1.0);
  }
`;

const windowVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const windowFragment = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }
  void main() {
    vec3 col = mix(vec3(0.16, 0.10, 0.42), vec3(0.02, 0.03, 0.12), vUv.y);
    col += vec3(0.35, 0.12, 0.4) * smoothstep(0.35, 0.0, vUv.y) * 0.6;
    vec2 g = vUv * vec2(28.0, 34.0);
    float h = hash(floor(g));
    float star = step(0.975, h) * smoothstep(0.25, 0.0, length(fract(g) - 0.5));
    col += vec3(1.0) * star * (0.6 + 0.4 * sin(uTime * 1.7 + h * 40.0));
    float moon = smoothstep(0.105, 0.095, length((vUv - vec2(0.68, 0.74)) * vec2(1.0, 1.25)));
    float moonShade = smoothstep(0.1, 0.09, length((vUv - vec2(0.71, 0.76)) * vec2(1.0, 1.25)));
    col = mix(col, vec3(1.0, 0.93, 0.8), moon * (1.0 - moonShade * 0.85));
    col += vec3(0.9, 0.8, 1.0) * 0.18 * exp(-length((vUv - vec2(0.68, 0.74)) * 5.0));
    gl_FragColor = vec4(col, 1.0);
  }
`;

function Cushion({ shadows }: { shadows: boolean }) {
  const geometry = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    const R = 0.92;
    const H = CUSHION_TOP;
    pts.push(new THREE.Vector2(0, 0));
    for (let i = 0; i <= 16; i++) {
      const a = -Math.PI / 2 + (i / 16) * Math.PI;
      pts.push(new THREE.Vector2(R - 0.12 + Math.cos(a) * 0.12 * 1.2, H / 2 + Math.sin(a) * (H / 2)));
    }
    pts.push(new THREE.Vector2(0, H - 0.01));
    return new THREE.LatheGeometry(pts, 64);
  }, []);
  return (
    <mesh geometry={geometry} castShadow={shadows} receiveShadow={shadows}>
      <meshPhysicalMaterial color="#5b3fd0" roughness={0.85} sheen={1} sheenRoughness={0.5} sheenColor="#c4b5fd" />
    </mesh>
  );
}

function Plant({ position, scale = 1 }: { position: [number, number, number]; scale?: number }) {
  const leaves = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const a = (i / 7) * Math.PI * 2 + 0.4;
        return { a, tilt: 0.6 + (i % 3) * 0.18, len: 0.55 + (i % 2) * 0.2 };
      }),
    [],
  );
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.25, 0]}>
        <cylinderGeometry args={[0.24, 0.18, 0.5, 24]} />
        <meshStandardMaterial color="#2b2168" roughness={0.6} />
      </mesh>
      {leaves.map((leaf, i) => (
        <mesh
          key={i}
          position={[Math.sin(leaf.a) * 0.18, 0.55 + leaf.len * 0.45, Math.cos(leaf.a) * 0.18]}
          rotation={[Math.cos(leaf.a) * leaf.tilt, 0, -Math.sin(leaf.a) * leaf.tilt]}
          scale={[0.16, leaf.len, 0.05]}
        >
          <sphereGeometry args={[1, 12, 10]} />
          <meshStandardMaterial color={i % 2 ? '#1d6b6a' : '#238079'} roughness={0.7} />
        </mesh>
      ))}
    </group>
  );
}

function FloorLamp({ position, light }: { position: [number, number, number]; light: boolean }) {
  const glow = useMemo(() => radialGlowTexture('rgba(255,196,140,0.9)'), []);
  return (
    <group position={position}>
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.22, 0.26, 0.04, 24]} />
        <meshStandardMaterial color="#1c1650" metalness={0.6} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.85, 0]}>
        <cylinderGeometry args={[0.02, 0.02, 1.7, 8]} />
        <meshStandardMaterial color="#2a2270" metalness={0.7} roughness={0.3} />
      </mesh>
      <mesh position={[0, 1.85, 0]}>
        <cylinderGeometry args={[0.2, 0.34, 0.38, 28, 1, true]} />
        <meshStandardMaterial color="#ffd7a8" emissive="#ffb070" emissiveIntensity={1.4} side={THREE.DoubleSide} />
      </mesh>
      <sprite position={[0, 1.8, 0]} scale={[1.8, 1.8, 1]}>
        <spriteMaterial map={glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0.55} />
      </sprite>
      {light && <pointLight position={[0, 1.75, 0.2]} color="#ffb47a" intensity={5} distance={6} decay={1.6} />}
    </group>
  );
}

function GlowShelf({ position }: { position: [number, number, number] }) {
  const orbs: Array<[number, string]> = [
    [-0.42, '#22d3ee'],
    [0, '#f472b6'],
    [0.42, '#fbbf24'],
  ];
  return (
    <group position={position}>
      <mesh>
        <boxGeometry args={[1.4, 0.06, 0.32]} />
        <meshStandardMaterial color="#231b5e" roughness={0.5} />
      </mesh>
      {orbs.map(([x, color]) => (
        <mesh key={color} position={[x, 0.13, 0]}>
          <sphereGeometry args={[0.1, 20, 16]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.8} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** The immersive room: curved backdrop, night window, props, rug, cushion and the reactive halo. */
export function Room({ profile }: { profile: QualityProfile }) {
  const [wallUniforms] = useState(() => ({ uTime: { value: 0 } }));
  const [windowUniforms] = useState(() => ({ uTime: { value: 0 } }));
  const wallMaterial = useRef<THREE.ShaderMaterial>(null);
  const windowMaterial = useRef<THREE.ShaderMaterial>(null);
  const textures = useMemo(
    () => ({
      shadow: contactShadowTexture(),
      rug: rugTexture(),
      floorGlow: radialGlowTexture('rgba(124,92,255,0.55)'),
      halo: radialGlowTexture('rgba(255,255,255,0.75)'),
      beam: radialGlowTexture('rgba(190,170,255,0.32)'),
    }),
    [],
  );

  const haloRing = useRef<THREE.Mesh>(null);
  const haloGlow = useRef<THREE.Sprite>(null);
  const haloColor = useRef(new THREE.Color('#8b5cf6'));

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    if (wallMaterial.current) wallMaterial.current.uniforms.uTime.value = t;
    if (windowMaterial.current) windowMaterial.current.uniforms.uTime.value = t;
    const state = characterSignals.state;
    const engine = getAudioEngine();
    const level = state === 'speaking' ? Math.min(1, engine.outputLevel() * 5) : state === 'listening' ? characterSignals.userLevel : 0;
    haloColor.current.lerp(HALO[state], 1 - Math.exp(-dt * 3));
    const pulse = state === 'thinking' ? 0.5 + 0.5 * Math.sin(t * 4) : 0;
    if (haloRing.current) {
      const material = haloRing.current.material as THREE.MeshBasicMaterial;
      material.color.copy(haloColor.current);
      material.opacity = 0.45 + level * 0.5 + pulse * 0.2;
      haloRing.current.rotation.z = t * 0.15;
      haloRing.current.scale.setScalar(1 + level * 0.06);
    }
    if (haloGlow.current) {
      haloGlow.current.material.color.copy(haloColor.current);
      haloGlow.current.material.opacity = 0.28 + level * 0.45 + pulse * 0.15;
      haloGlow.current.scale.setScalar(4.6 + level * 0.8);
    }
  });

  return (
    <group>
      {/* Floor */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow={profile.shadows}>
        <circleGeometry args={[14, 64]} />
        <meshStandardMaterial color="#120c33" roughness={0.88} metalness={0.05} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.003, 0]}>
        <planeGeometry args={[7, 7]} />
        <meshBasicMaterial map={textures.floorGlow} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, 0]} receiveShadow={profile.shadows}>
        <circleGeometry args={[1.85, 64]} />
        <meshStandardMaterial map={textures.rug} roughness={0.95} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.012, 0.05]}>
        <planeGeometry args={[2.6, 2.6]} />
        <meshBasicMaterial map={textures.shadow} transparent depthWrite={false} opacity={0.9} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, CUSHION_TOP + 0.004, 0.02]}>
        <planeGeometry args={[1.7, 1.7]} />
        <meshBasicMaterial map={textures.shadow} transparent depthWrite={false} opacity={0.75} polygonOffset polygonOffsetFactor={-2} />
      </mesh>

      <Cushion shadows={profile.shadows} />

      {/* Curved backdrop wall */}
      <mesh position={[0, 3.4, 0]}>
        <cylinderGeometry args={[7.5, 7.5, 7, 64, 1, true, Math.PI * 0.42, Math.PI * 1.16]} />
        <shaderMaterial ref={wallMaterial} vertexShader={wallVertex} fragmentShader={wallFragment} uniforms={wallUniforms} side={THREE.BackSide} />
      </mesh>

      {/* Night-sky window */}
      <group position={[-3.4, 3.0, -6.1]} rotation-y={0.5}>
        <mesh>
          <planeGeometry args={[2.3, 2.9]} />
          <shaderMaterial ref={windowMaterial} vertexShader={windowVertex} fragmentShader={windowFragment} uniforms={windowUniforms} />
        </mesh>
        {[
          [0, 1.5, 2.5, 0.08],
          [0, -1.5, 2.5, 0.08],
          [-1.2, 0, 0.08, 3.08],
          [1.2, 0, 0.08, 3.08],
          [0, 0, 0.05, 2.9],
          [0, 0.15, 2.3, 0.05],
        ].map(([x, y, w, h], i) => (
          <mesh key={i} position={[x, y, 0.02]}>
            <planeGeometry args={[w, h]} />
            <meshBasicMaterial color="#7c5cff" toneMapped={false} />
          </mesh>
        ))}
      </group>

      {/* Reactive halo behind Leemo */}
      <mesh ref={haloRing} position={[0, 1.6, -1.05]}>
        <torusGeometry args={[1.55, 0.018, 8, 128]} />
        <meshBasicMaterial color="#8b5cf6" transparent opacity={0.5} toneMapped={false} />
      </mesh>
      <sprite ref={haloGlow} position={[0, 1.6, -1.15]} scale={[4.6, 4.6, 1]}>
        <spriteMaterial map={textures.halo} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0.3} />
      </sprite>

      {/* Soft light beam from above */}
      <mesh position={[0, 3.3, -0.4]}>
        <coneGeometry args={[1.9, 5.2, 48, 1, true]} />
        <meshBasicMaterial color="#a78bfa" transparent opacity={0.05} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
      </mesh>

      <FloorLamp position={[-2.7, 0, -1.6]} light={profile.lampLight} />
      <Plant position={[2.75, 0, -1.9]} scale={1.15} />
      <Plant position={[-4.2, 0, -3.4]} scale={0.9} />
      <GlowShelf position={[3.5, 2.5, -4.9]} />
    </group>
  );
}
