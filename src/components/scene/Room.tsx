'use client';

import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getAudioEngine } from '@/lib/audio/audio-engine';
import { characterSignals } from '@/lib/character/signals';
import type { QualityProfile } from '@/lib/device/quality';
import { STATE_COLORS } from '@/components/hud/state';
import type { ConversationState } from '@/store/app-store';
import { contactShadowTexture, radialGlowTexture } from './textures';

/** Top of the pedestal Leemo sits on. */
export const CUSHION_TOP = 0.2;
export const STUDIO_BG = '#101015';

const RING_COLORS = Object.fromEntries(
  Object.entries(STATE_COLORS).map(([k, v]) => [k, new THREE.Color(k === 'idle' ? '#7c6cf6' : v)]),
) as Record<ConversationState, THREE.Color>;

const backdropVertex = /* glsl */ `
  varying vec3 vPos;
  void main() {
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
/** Neutral studio cyclorama: slightly lighter behind the subject, darker at the edges. */
const backdropFragment = /* glsl */ `
  varying vec3 vPos;
  uniform vec3 uTint;
  void main() {
    float h = clamp((vPos.y + 4.0) / 8.0, 0.0, 1.0);
    // Angular distance from the back of the cyclorama (atan wraps at +/-pi).
    float d = 3.14159 - abs(atan(vPos.x, vPos.z));
    float center = exp(-pow(d * 1.25, 2.0));
    vec3 base = mix(vec3(0.075, 0.075, 0.095), vec3(0.05, 0.05, 0.065), smoothstep(0.2, 0.9, h));
    base += vec3(0.035, 0.035, 0.05) * center * (1.0 - h);
    base += uTint * 0.05 * center * smoothstep(0.65, 0.2, h);
    gl_FragColor = vec4(base, 1.0);
  }
`;

function Pedestal({ shadows }: { shadows: boolean }) {
  const geometry = useMemo(() => {
    const R = 1.05;
    const H = CUSHION_TOP;
    const b = 0.05; // bevel
    const pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(R - 0.04, 0),
      new THREE.Vector2(R, 0.04),
      new THREE.Vector2(R, H - b),
      new THREE.Vector2(R - b * 0.3, H - b * 0.3),
      new THREE.Vector2(R - b, H),
      new THREE.Vector2(0, H),
    ];
    return new THREE.LatheGeometry(pts, 96);
  }, []);
  return (
    <mesh geometry={geometry} castShadow={shadows} receiveShadow={shadows}>
      <meshStandardMaterial color="#1c1c24" roughness={0.42} metalness={0.25} />
    </mesh>
  );
}

/** Minimal studio: backdrop, floor, pedestal with a state-coloured light ring. */
export function Room({ profile }: { profile: QualityProfile }) {
  const [backdropUniforms] = useState(() => ({ uTint: { value: new THREE.Color('#7c6cf6') } }));
  const backdrop = useRef<THREE.ShaderMaterial>(null);
  const ring = useRef<THREE.Mesh>(null);
  const floorGlow = useRef<THREE.Mesh>(null);
  const color = useRef(new THREE.Color('#7c6cf6'));
  const textures = useMemo(
    () => ({
      shadow: contactShadowTexture(),
      floor: radialGlowTexture('rgba(255,255,255,0.07)'),
      glow: radialGlowTexture('rgba(255,255,255,0.9)'),
    }),
    [],
  );

  useFrame(({ clock }, dt) => {
    const state = characterSignals.state;
    const engine = getAudioEngine();
    const level = state === 'speaking' ? Math.min(1, engine.outputLevel() * 5) : state === 'listening' ? characterSignals.userLevel : 0;
    color.current.lerp(RING_COLORS[state], 1 - Math.exp(-dt * 4));
    const breathe = state === 'thinking' || state === 'connecting' ? 0.5 + 0.5 * Math.sin(clock.elapsedTime * 4) : 0;
    if (ring.current) {
      const m = ring.current.material as THREE.MeshBasicMaterial;
      m.color.copy(color.current);
      m.opacity = state === 'idle' ? 0.45 : 0.6 + level * 0.4 + breathe * 0.2;
    }
    if (floorGlow.current) {
      const m = floorGlow.current.material as THREE.MeshBasicMaterial;
      m.color.copy(color.current);
      m.opacity = (state === 'idle' ? 0.1 : 0.18) + level * 0.35 + breathe * 0.08;
    }
    if (backdrop.current) backdrop.current.uniforms.uTint.value.copy(color.current);
  });

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow={profile.shadows}>
        <circleGeometry args={[16, 64]} />
        <meshStandardMaterial color="#0c0c11" roughness={0.9} metalness={0.05} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.002, 0]}>
        <planeGeometry args={[9, 9]} />
        <meshBasicMaterial map={textures.floor} transparent depthWrite={false} />
      </mesh>
      <mesh ref={floorGlow} rotation-x={-Math.PI / 2} position={[0, 0.004, 0]}>
        <planeGeometry args={[4.4, 4.4]} />
        <meshBasicMaterial map={textures.glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0.12} toneMapped={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, 0.05]}>
        <planeGeometry args={[3, 3]} />
        <meshBasicMaterial map={textures.shadow} transparent depthWrite={false} opacity={0.85} />
      </mesh>

      <Pedestal shadows={profile.shadows} />
      {/* Light ring around the pedestal: colour = conversation state, brightness = voice level. */}
      <mesh ref={ring} rotation-x={-Math.PI / 2} position={[0, CUSHION_TOP - 0.035, 0]}>
        <torusGeometry args={[1.058, 0.009, 8, 160]} />
        <meshBasicMaterial color="#7c6cf6" transparent opacity={0.5} toneMapped={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, CUSHION_TOP + 0.003, 0.02]}>
        <planeGeometry args={[1.8, 1.8]} />
        <meshBasicMaterial map={textures.shadow} transparent depthWrite={false} opacity={0.7} polygonOffset polygonOffsetFactor={-2} />
      </mesh>

      <mesh position={[0, 4, 0]}>
        <cylinderGeometry args={[9, 9, 8, 96, 1, true]} />
        <shaderMaterial ref={backdrop} vertexShader={backdropVertex} fragmentShader={backdropFragment} uniforms={backdropUniforms} side={THREE.BackSide} />
      </mesh>
    </group>
  );
}
