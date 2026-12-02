'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, type ThreeEvent } from '@react-three/fiber';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { getAudioEngine } from '@/lib/audio/audio-engine';
import { reactionForPart } from '@/lib/character/animation';
import { characterSignals, triggerReaction } from '@/lib/character/signals';
import { emitBurst } from '@/components/hud/TapBurst';
import { LeemoRig } from './leemo-rig';
import { CUSHION_TOP } from './Room';

export const CHARACTER_URL = '/models/leemo.glb';

/** Leemo: loads the compressed rigged GLB and drives it every frame. */
export function LeemoCharacter({ shadows }: { shadows: boolean }) {
  const gltf = useLoader(GLTFLoader, CHARACTER_URL, (loader) => {
    loader.setMeshoptDecoder(MeshoptDecoder);
  });
  const rig = useMemo(() => new LeemoRig(gltf.scene, { shadows }), [gltf, shadows]);
  const freq = useRef<Float32Array<ArrayBuffer> | null>(null);

  useEffect(() => () => void (document.body.style.cursor = ''), []);

  useFrame(({ clock }, delta) => {
    const engine = getAudioEngine();
    const analyser = engine.outputAnalyser;
    let level = 0;
    if (analyser && engine.playing) {
      if (!freq.current || freq.current.length !== analyser.frequencyBinCount) freq.current = new Float32Array(analyser.frequencyBinCount);
      analyser.getFloatFrequencyData(freq.current);
      level = engine.outputLevel();
    }
    rig.update(clock.elapsedTime, Math.min(delta, 1 / 20), {
      state: characterSignals.state,
      userLevel: characterSignals.userLevel,
      pointer: characterSignals.pointer,
      reaction: characterSignals.reaction,
      audio: { playing: engine.playing, level, freq: freq.current, sampleRate: engine.sampleRate },
      nowMs: performance.now(),
    });
  });

  const onTap = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    const { kind, side } = reactionForPart(event.object.name);
    triggerReaction(kind, side);
    emitBurst({
      x: event.nativeEvent.clientX,
      y: event.nativeEvent.clientY,
      kind: kind === 'pat' || kind === 'tickle' || kind === 'highfive' ? 'heart' : 'star',
    });
  };

  return (
    <primitive
      object={gltf.scene}
      position={[0, CUSHION_TOP, 0]}
      onPointerDown={onTap}
      onPointerOver={() => (document.body.style.cursor = 'pointer')}
      onPointerOut={() => (document.body.style.cursor = '')}
    />
  );
}
