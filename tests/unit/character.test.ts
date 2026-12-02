import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import {
  BlinkScheduler,
  NEUTRAL,
  REACTIONS,
  STATE_EXPRESSIONS,
  blendExpression,
  layerExpression,
  reactionEnvelope,
  reactionForPart,
} from '@/lib/character/animation';
import { LeemoRig, type RigInputs } from '@/components/scene/leemo-rig';
import { sine, spectrumDb } from './helpers';

describe('expressions', () => {
  it('every conversation state has a distinct expression', () => {
    const states = Object.keys(STATE_EXPRESSIONS);
    expect(states.sort()).toEqual(['connecting', 'disconnected', 'idle', 'listening', 'speaking', 'thinking']);
    expect(STATE_EXPRESSIONS.listening.earPerk).toBeGreaterThan(STATE_EXPRESSIONS.idle.earPerk);
    expect(STATE_EXPRESSIONS.thinking.think).toBe(1);
    expect(STATE_EXPRESSIONS.speaking.smile).toBeGreaterThan(STATE_EXPRESSIONS.thinking.smile);
    expect(STATE_EXPRESSIONS.disconnected.earPerk).toBeLessThan(0);
  });

  it('blends smoothly and frame-rate independently', () => {
    const target = STATE_EXPRESSIONS.speaking;
    let a = { ...NEUTRAL };
    for (let i = 0; i < 60; i++) a = blendExpression(a, target, 1 / 60);
    let b = { ...NEUTRAL };
    for (let i = 0; i < 30; i++) b = blendExpression(b, target, 1 / 30);
    expect(a.smile).toBeCloseTo(b.smile, 5);
    expect(a.smile).toBeGreaterThan(0.4 * 0.9);
    const one = blendExpression(NEUTRAL, target, 1 / 60);
    expect(one.smile).toBeLessThan(target.smile * 0.2); // no snapping
  });

  it('layers reactions with an attack/hold/release envelope', () => {
    expect(reactionEnvelope(0, 1)).toBe(0);
    expect(reactionEnvelope(0.5, 1)).toBe(1);
    expect(reactionEnvelope(1.01, 1)).toBe(0);
    const pat = layerExpression(STATE_EXPRESSIONS.idle, REACTIONS.pat.expression, 1);
    expect(pat.lidUpper).toBe(1);
    expect(pat.blush).toBe(1);
    expect(layerExpression(STATE_EXPRESSIONS.idle, REACTIONS.pat.expression, 0)).toEqual(STATE_EXPRESSIONS.idle);
  });

  it('blinks naturally every few seconds', () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const blink = new BlinkScheduler(random, 0);
    const closures: number[] = [];
    let wasClosed = false;
    for (let t = 0; t < 30; t += 1 / 120) {
      const v = blink.update(t, false);
      if (v > 0.9 && !wasClosed) closures.push(t);
      wasClosed = v > 0.9;
    }
    expect(closures.length).toBeGreaterThanOrEqual(5);
    expect(closures.length).toBeLessThanOrEqual(18);
  });

  it('maps tapped parts to reactions', () => {
    expect(reactionForPart('HeadMesh')).toEqual({ kind: 'pat', side: 1 });
    expect(reactionForPart('EarOuterR')).toEqual({ kind: 'ear', side: -1 });
    expect(reactionForPart('Nose').kind).toBe('boop');
    expect(reactionForPart('BodyMesh').kind).toBe('tickle');
    expect(reactionForPart('TailMesh').kind).toBe('tail');
    expect(reactionForPart('BeanL2')).toEqual({ kind: 'highfive', side: 1 });
    expect(reactionForPart('Gem').kind).toBe('sparkle');
  });
});

/** Minimal scene following the rig naming contract. */
function fakeCharacter() {
  const root = new THREE.Group();
  root.name = 'Root';
  const make = (name: string, parent: THREE.Object3D = root) => {
    const o = new THREE.Object3D();
    o.name = name;
    parent.add(o);
    return o;
  };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geo.morphAttributes.position = ['open', 'wide', 'round', 'smile'].map((n) => {
    const a = new THREE.Float32BufferAttribute(new Float32Array(9), 3);
    a.name = n;
    return a;
  });
  const mouth = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
  mouth.name = 'MouthCavity';
  mouth.updateMorphTargets();
  root.add(mouth);
  const gem = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ emissive: '#22d3ee' }));
  gem.name = 'Gem';
  root.add(gem);
  const body = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
  body.name = 'BodyMesh';
  root.add(body);
  const head = make('Head');
  const lid = make('LidUpperL', head);
  lid.rotation.x = -0.9;
  make('EarL', head).rotation.set(-0.12, 0, -0.42);
  make('ArmR');
  make('ForearmR', root.getObjectByName('ArmR')!);
  for (let i = 0; i <= 5; i++) make(`TailBone${i}`);
  return { root, mouth, lid, head, gem };
}

function inputs(overrides: Partial<RigInputs> = {}): RigInputs {
  return {
    state: 'idle',
    userLevel: 0,
    pointer: { x: 0, y: 0, at: -1e9 },
    reaction: null,
    audio: { playing: false, level: 0, freq: null, sampleRate: 48000 },
    nowMs: 0,
    ...overrides,
  };
}

describe('Leemo rig', () => {
  it('lip-syncs to the actual playback signal and closes when playback ends', () => {
    const { root, mouth } = fakeCharacter();
    const rig = new LeemoRig(root, { shadows: false });
    const open = () => mouth.morphTargetInfluences![mouth.morphTargetDictionary!.open];
    const freq = spectrumDb(sine(500, 512, 48000), 48000);
    let t = 0;
    for (let i = 0; i < 30; i++) rig.update((t += 1 / 60), 1 / 60, inputs({ state: 'speaking', audio: { playing: true, level: 0.25, freq, sampleRate: 48000 } }));
    expect(open()).toBeGreaterThan(0.4);
    for (let i = 0; i < 60; i++) rig.update((t += 1 / 60), 1 / 60, inputs({ state: 'listening' }));
    expect(open()).toBeLessThan(0.02);
  });

  it('does not move the mouth with silence even while "speaking"', () => {
    const { root, mouth } = fakeCharacter();
    const rig = new LeemoRig(root, { shadows: false });
    for (let i = 0; i < 30; i++) rig.update(i / 60, 1 / 60, inputs({ state: 'speaking', audio: { playing: true, level: 0, freq: null, sampleRate: 48000 } }));
    expect(mouth.morphTargetInfluences![mouth.morphTargetDictionary!.open]).toBeLessThan(0.01);
  });

  it('blinks, breathes and closes the eyes for a head pat', () => {
    const { root, lid } = fakeCharacter();
    const rig = new LeemoRig(root, { shadows: false });
    let maxLid = -Infinity;
    for (let i = 0; i < 600; i++) {
      rig.update(i / 60, 1 / 60, inputs());
      maxLid = Math.max(maxLid, lid.rotation.x);
    }
    expect(maxLid).toBeGreaterThan(0.6); // at least one full blink in 10 s
    rig.update(10.01, 1 / 60, inputs({ reaction: { kind: 'pat', side: 1, at: 1 } }));
    for (let i = 0; i < 50; i++) rig.update(10.02 + i / 60, 1 / 60, inputs({ reaction: { kind: 'pat', side: 1, at: 1 } }));
    expect(lid.rotation.x).toBeGreaterThan(0.6);
  });

  it('raises the paw to the chin while thinking', () => {
    const { root } = fakeCharacter();
    const rig = new LeemoRig(root, { shadows: false });
    const arm = root.getObjectByName('ArmR')!;
    for (let i = 0; i < 120; i++) rig.update(i / 60, 1 / 60, inputs({ state: 'thinking' }));
    expect(arm.rotation.x).toBeLessThan(-1);
  });

  it('tolerates models that miss optional nodes', () => {
    const scene = new THREE.Group();
    const rig = new LeemoRig(scene, { shadows: true });
    expect(() => rig.update(0.1, 1 / 60, inputs({ state: 'speaking' }))).not.toThrow();
  });
});

describe('character asset (public/models/leemo.glb)', () => {
  it('is compressed and follows the rig contract', async () => {
    await MeshoptDecoder.ready;
    const bytes = await readFile('public/models/leemo.glb');
    expect(bytes.byteLength).toBeLessThan(600 * 1024);
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const doc = await io.readBinary(new Uint8Array(bytes));
    expect(doc.getRoot().listExtensionsUsed().map((e) => e.extensionName)).toContain('EXT_meshopt_compression');
    const names = new Set(doc.getRoot().listNodes().map((n) => n.getName()));
    for (const required of [
      'Root', 'BodyMesh', 'Head', 'EyeL', 'EyeR', 'LookL', 'LookR', 'LidUpperL', 'LidUpperR', 'LidLowerL', 'LidLowerR',
      'BrowL', 'BrowR', 'EarL', 'EarR', 'ArmL', 'ArmR', 'ForearmL', 'ForearmR', 'Gem', 'MouthCavity', 'Tongue', 'LipLine',
      'TailBone0', 'TailBone5', 'TailMesh',
    ]) {
      expect(names.has(required), required).toBe(true);
    }
    const mouth = doc.getRoot().listNodes().find((n) => n.getName() === 'MouthCavity')!;
    expect(mouth.getMesh()!.getExtras().targetNames).toEqual(['open', 'wide', 'round', 'smile']);
    const tail = doc.getRoot().listNodes().find((n) => n.getName() === 'TailMesh')!;
    expect(tail.getSkin()!.listJoints()).toHaveLength(6);
  });
});
