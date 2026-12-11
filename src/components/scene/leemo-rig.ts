import * as THREE from 'three';
import { LipSyncAnalyzer } from '@/lib/audio/lipsync';
import {
  BlinkScheduler,
  REACTIONS,
  STATE_EXPRESSIONS,
  blendExpression,
  layerExpression,
  reactionEnvelope,
  type Expression,
} from '@/lib/character/animation';
import type { Reaction } from '@/lib/character/signals';
import type { ConversationState } from '@/store/app-store';

const MORPH_NAMES = ['open', 'wide', 'round', 'smile'] as const;

const ANIMATED = [
  'Root',
  'BodyMesh',
  'Head',
  'EyeL',
  'EyeR',
  'LookL',
  'LookR',
  'LidUpperL',
  'LidUpperR',
  'LidLowerL',
  'LidLowerR',
  'BrowL',
  'BrowR',
  'EarL',
  'EarR',
  'ArmL',
  'ArmR',
  'ForearmL',
  'ForearmR',
  'WhiskersL',
  'WhiskersR',
  'TailBone0',
  'TailBone1',
  'TailBone2',
  'TailBone3',
  'TailBone4',
  'TailBone5',
] as const;

const GEM_COLORS: Record<ConversationState, THREE.Color> = {
  idle: new THREE.Color('#818cf8'),
  connecting: new THREE.Color('#fbbf24'),
  listening: new THREE.Color('#60a5fa'),
  thinking: new THREE.Color('#a78bfa'),
  speaking: new THREE.Color('#8b7cf8'),
  disconnected: new THREE.Color('#52525b'),
};

interface Rest {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: THREE.Vector3;
}

export interface RigInputs {
  state: ConversationState;
  userLevel: number;
  pointer: { x: number; y: number; at: number };
  reaction: { kind: Reaction; side: 1 | -1; at: number } | null;
  audio: { playing: boolean; level: number; freq: Float32Array | null; sampleRate: number };
  /** performance.now() in ms. */
  nowMs: number;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const damp = (dt: number, rate: number) => 1 - Math.exp(-rate * dt);

/** Missing optional nodes are ignored, so any GLB following the naming contract works. */
export class LeemoRig {
  private readonly nodes = new Map<string, THREE.Object3D>();
  private readonly rest = new Map<THREE.Object3D, Rest>();
  private readonly morphMeshes: THREE.Mesh[] = [];
  private gemMaterial: THREE.MeshStandardMaterial | null = null;
  private readonly blushMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly lipsync = new LipSyncAnalyzer();
  private readonly blink = new BlinkScheduler();
  private expr: Expression = { ...STATE_EXPRESSIONS.idle };
  private gaze = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: -0.06, nextShift: 0, thinkSide: 1 };
  private headFollow = { yaw: 0, pitch: 0 };
  private reaction: { kind: Reaction; side: 1 | -1; start: number; atMs: number } | null = null;
  private earTwitch = { side: 1 as 1 | -1, start: -10, next: 3 };
  private wave = { L: 0, R: 0 };
  private speechEnv = 0;
  private nod = 0;
  private prevLevel = 0;

  constructor(scene: THREE.Object3D, options: { shadows: boolean }) {
    scene.traverse((object) => {
      if (object.name) this.nodes.set(object.name, object);
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = options.shadows;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false; // skinned / morphing parts would otherwise pop at screen edges
      if (mesh.morphTargetDictionary && MORPH_NAMES.some((n) => n in mesh.morphTargetDictionary!)) {
        this.morphMeshes.push(mesh);
        const material = mesh.material as THREE.Material;
        material.polygonOffset = true;
        material.polygonOffsetFactor = -2;
        material.polygonOffsetUnits = -2;
      }
      if (/^Blush/.test(mesh.name)) {
        const material = (mesh.material as THREE.MeshBasicMaterial).clone();
        material.depthWrite = false;
        mesh.material = material;
        this.blushMaterials.push(material);
      }
      if (mesh.name === 'Gem') {
        const material = (mesh.material as THREE.MeshStandardMaterial).clone();
        mesh.material = material;
        this.gemMaterial = material;
      }
    });
    for (const name of ANIMATED) {
      const node = this.nodes.get(name);
      if (node) this.rest.set(node, { position: node.position.clone(), rotation: node.rotation.clone(), scale: node.scale.clone() });
    }
  }

  private node(name: (typeof ANIMATED)[number]): THREE.Object3D | undefined {
    return this.nodes.get(name);
  }

  private restOf(node: THREE.Object3D): Rest {
    return this.rest.get(node)!;
  }

  /** Advance the animation. `time` in seconds, `dt` clamped by the caller. */
  update(time: number, dt: number, input: RigInputs): void {
    // ---- reactions & expression -------------------------------------------------
    if (input.reaction && input.reaction.at !== this.reaction?.atMs) {
      this.reaction = { kind: input.reaction.kind, side: input.reaction.side, start: time, atMs: input.reaction.at };
      if (input.reaction.kind === 'ear') this.earTwitch = { side: input.reaction.side, start: time, next: time + rand(3, 7) };
    }
    let target = STATE_EXPRESSIONS[input.state];
    let reactionWeight = 0;
    let reactionTime = 0;
    if (this.reaction) {
      const spec = REACTIONS[this.reaction.kind];
      reactionTime = time - this.reaction.start;
      reactionWeight = reactionEnvelope(reactionTime, spec.duration);
      if (reactionTime > spec.duration) this.reaction = null;
      else target = layerExpression(target, spec.expression, reactionWeight);
    }
    if (input.state === 'listening') {
      target = { ...target, earPerk: target.earPerk + input.userLevel * 0.35, browRaise: target.browRaise + input.userLevel * 0.25 };
    }
    this.expr = blendExpression(this.expr, target, dt, reactionWeight > 0 ? 9 : 4.5);
    const e = this.expr;
    const reaction = this.reaction;

    // ---- audio: lip-sync + speech envelope ----------------------------------------
    const level = input.audio.playing ? input.audio.level : 0;
    const mouth = this.lipsync.update(level, input.audio.playing ? input.audio.freq : null, input.audio.sampleRate, dt);
    const loud = Math.min(1, level * 5);
    this.speechEnv += (loud - this.speechEnv) * damp(dt, 10);
    if (loud - this.prevLevel > 0.12) this.nod = Math.min(1, this.nod + 0.6); // syllable onset -> small nod
    this.prevLevel = loud;
    this.nod *= Math.exp(-dt * 7);

    // ---- breathing & body ---------------------------------------------------------
    const breath = Math.sin((time * Math.PI * 2) / 3.6);
    const body = this.node('BodyMesh');
    if (body) {
      const r = this.restOf(body);
      body.scale.set(r.scale.x * (1 + 0.012 * breath), r.scale.y * (1 + 0.018 * breath), r.scale.z * (1 + 0.012 * breath));
    }
    const root = this.node('Root');
    if (root) {
      const r = this.restOf(root);
      let hop = 0;
      if (reaction?.kind === 'tickle') hop = Math.abs(Math.sin(reactionTime * 13)) * 0.045 * reactionWeight;
      if (reaction?.kind === 'hello' || reaction?.kind === 'highfive') hop = Math.max(0, Math.sin(reactionTime * 7)) * 0.02 * reactionWeight;
      root.position.y = r.position.y + hop + this.speechEnv * 0.006 * Math.sin(time * 9);
      root.rotation.x = r.rotation.x + e.lean;
      root.rotation.z = r.rotation.z + 0.012 * Math.sin(time * 0.55) + (reaction?.kind === 'tickle' ? 0.05 * Math.sin(reactionTime * 13) * reactionWeight : 0);
    }

    // ---- gaze & head --------------------------------------------------------------
    this.updateGaze(time, dt, input);
    const head = this.node('Head');
    if (head) {
      const r = this.restOf(head);
      const purr = reaction?.kind === 'pat' ? 0.012 * Math.sin(time * 42) * reactionWeight : 0;
      const talkNod = this.speechEnv * 0.03 * Math.sin(time * 7.3) + this.nod * 0.05;
      head.position.y = r.position.y + 0.01 * breath;
      head.rotation.x = r.rotation.x + e.headPitch - this.headFollow.pitch + talkNod + 0.012 * breath;
      head.rotation.y = r.rotation.y + e.headYaw + this.headFollow.yaw + 0.04 * Math.sin(time * 0.37);
      head.rotation.z = r.rotation.z + e.headTilt + 0.03 * Math.sin(time * 0.29) + purr + this.speechEnv * 0.02 * Math.sin(time * 3.1);
    }

    // ---- eyes ---------------------------------------------------------------------
    const blink = this.blink.update(time, input.state === 'speaking');
    const upper = clamp01(Math.max(e.lidUpper - this.gaze.pitch * 0.45, blink));
    for (const side of ['L', 'R'] as const) {
      const eye = this.nodes.get(`Eye${side}`);
      if (eye) eye.scale.setScalar(this.restOf(eye).scale.x * (1 + 0.15 * e.eyeScale));
      const look = this.nodes.get(`Look${side}`);
      if (look) {
        look.rotation.y = this.restOf(look).rotation.y + THREE.MathUtils.clamp(this.gaze.yaw, -0.4, 0.4);
        look.rotation.x = this.restOf(look).rotation.x - THREE.MathUtils.clamp(this.gaze.pitch, -0.3, 0.3);
      }
      const lidU = this.nodes.get(`LidUpper${side}`);
      if (lidU) lidU.rotation.x = lerp(this.restOf(lidU).rotation.x, 1.0, upper);
      const lidL = this.nodes.get(`LidLower${side}`);
      if (lidL) lidL.rotation.x = lerp(this.restOf(lidL).rotation.x, 0.12, clamp01(e.lidLower));
    }

    // ---- brows --------------------------------------------------------------------
    for (const [side, sign] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      const brow = this.nodes.get(`Brow${side}`);
      if (!brow) continue;
      const r = this.restOf(brow);
      const asym = sign > 0 ? e.browAsym * 0.03 : -e.browAsym * 0.012;
      brow.position.y = r.position.y + 0.034 * e.browRaise + asym + this.speechEnv * 0.01;
      brow.rotation.z = r.rotation.z - sign * 0.32 * e.browTilt + (sign > 0 ? 0.12 * e.browAsym : 0);
    }

    // ---- ears ---------------------------------------------------------------------
    if (time > this.earTwitch.next) this.earTwitch = { side: Math.random() < 0.5 ? 1 : -1, start: time, next: time + rand(3, 8) };
    const twitchT = time - this.earTwitch.start;
    const twitch = twitchT < 0.35 ? Math.sin((twitchT / 0.35) * Math.PI) : 0;
    for (const [side, sign] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      const ear = this.nodes.get(`Ear${side}`);
      if (!ear) continue;
      const r = this.restOf(ear);
      const p = e.earPerk + (input.state === 'thinking' && sign < 0 ? -0.5 : 0);
      const flick = this.earTwitch.side === sign ? twitch * (reaction?.kind === 'ear' ? 0.6 : 0.22) : 0;
      if (p >= 0) {
        ear.rotation.x = r.rotation.x + 0.28 * p;
        ear.rotation.z = r.rotation.z * (1 - 0.22 * p) - sign * flick;
      } else {
        ear.rotation.x = r.rotation.x + 0.4 * p;
        ear.rotation.z = r.rotation.z * (1 - 0.75 * p) - sign * flick;
      }
    }

    // ---- mouth (morph targets) ----------------------------------------------------
    const laugh = reaction?.kind === 'tickle' ? 0.25 * Math.abs(Math.sin(reactionTime * 16)) * reactionWeight : 0;
    const open = clamp01(mouth.open + e.mouthOpen + laugh);
    const weights = {
      open,
      wide: clamp01(mouth.wide * 0.85),
      round: clamp01(mouth.round + e.mouthRound),
      smile: clamp01(e.smile * (1 - 0.35 * open)),
    };
    for (const mesh of this.morphMeshes) {
      const dict = mesh.morphTargetDictionary!;
      const influences = mesh.morphTargetInfluences!;
      for (const name of MORPH_NAMES) {
        const index = dict[name];
        if (index !== undefined) influences[index] = weights[name];
      }
    }

    // ---- whiskers -----------------------------------------------------------------
    for (const [side, sign] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      const whiskers = this.nodes.get(`Whiskers${side}`);
      if (!whiskers) continue;
      whiskers.rotation.z = this.restOf(whiskers).rotation.z + sign * (0.12 * e.smile + 0.1 * open + 0.04 * Math.sin(time * 1.7 + sign));
    }

    // ---- arms ---------------------------------------------------------------------
    const waveTarget = (side: 1 | -1) =>
      reaction && (reaction.kind === 'hello' ? side === 1 : reaction.kind === 'highfive' && reaction.side === side) ? reactionWeight : 0;
    this.wave.L += (waveTarget(1) - this.wave.L) * damp(dt, 10);
    this.wave.R += (waveTarget(-1) - this.wave.R) * damp(dt, 10);
    for (const [side, sign] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      const arm = this.nodes.get(`Arm${side}`);
      const fore = this.nodes.get(`Forearm${side}`);
      if (!arm || !fore) continue;
      const ra = this.restOf(arm);
      const rf = this.restOf(fore);
      const w = this.wave[side];
      const think = sign < 0 ? e.think : 0;
      const hug = e.hug;
      arm.rotation.x = ra.rotation.x - 0.3 * w - 1.38 * think - 0.3 * hug;
      arm.rotation.z = ra.rotation.z + sign * 2.65 * w + 0.3 * think - sign * 0.22 * hug;
      fore.rotation.x = rf.rotation.x - 0.27 * w - 1.85 * think - 0.55 * hug;
      fore.rotation.z = rf.rotation.z + sign * (0.5 * Math.sin(time * 12) - 0.15) * w;
    }

    // ---- tail ---------------------------------------------------------------------
    const energy = clamp01(e.tailEnergy + (reaction?.kind === 'tail' ? reactionWeight : 0));
    const amp = 0.05 + 0.17 * energy;
    const omega = 1.3 + 3.8 * energy;
    for (let i = 0; i <= 5; i++) {
      const bone = this.nodes.get(`TailBone${i}`);
      if (!bone) continue;
      const r = this.restOf(bone);
      bone.rotation.z = r.rotation.z + amp * Math.sin(time * omega - 0.65 * i) * (0.5 + 0.12 * i);
      bone.rotation.x = r.rotation.x + amp * 0.45 * Math.sin(time * omega * 0.73 - 0.5 * i);
    }

    // ---- gem & blush --------------------------------------------------------------
    if (this.gemMaterial) {
      this.gemMaterial.emissive.lerp(GEM_COLORS[input.state], damp(dt, 4));
      const listen = input.state === 'listening' ? input.userLevel * 1.6 : 0;
      const pulse = input.state === 'thinking' ? 0.6 * (0.5 + 0.5 * Math.sin(time * 5)) : 0;
      this.gemMaterial.emissiveIntensity = 0.7 + e.gemGlow * 0.8 + this.speechEnv * 2.6 + listen + pulse;
    }
    // Blush only shows during affectionate reactions (e.g. a head pat).
    for (const material of this.blushMaterials) material.opacity = 0.22 * clamp01((e.blush - 0.5) * 2);
  }

  private updateGaze(time: number, dt: number, input: RigInputs): void {
    const g = this.gaze;
    const camPitch = -0.06; // eye contact with the viewer
    if (time >= g.nextShift) {
      const roll = Math.random();
      switch (input.state) {
        case 'listening':
          g.targetYaw = rand(-0.05, 0.05);
          g.targetPitch = camPitch + rand(-0.03, 0.03);
          g.nextShift = time + rand(0.8, 2);
          break;
        case 'thinking':
          g.thinkSide = -g.thinkSide;
          g.targetYaw = 0.24 * g.thinkSide;
          g.targetPitch = 0.22;
          g.nextShift = time + rand(1.4, 2.6);
          break;
        case 'speaking':
          g.targetYaw = roll < 0.75 ? rand(-0.05, 0.05) : rand(-0.22, 0.22);
          g.targetPitch = roll < 0.75 ? camPitch : rand(-0.1, 0.12);
          g.nextShift = time + rand(0.9, 2.2);
          break;
        case 'disconnected':
          g.targetYaw = rand(-0.12, 0.12);
          g.targetPitch = -0.18;
          g.nextShift = time + rand(2, 4);
          break;
        default:
          g.targetYaw = roll < 0.4 ? 0 : rand(-0.24, 0.24);
          g.targetPitch = roll < 0.4 ? camPitch : rand(-0.12, 0.12);
          g.nextShift = time + rand(1.2, 3.5);
      }
    }
    let targetYaw = g.targetYaw;
    let targetPitch = g.targetPitch;
    const pointerFresh = input.nowMs - input.pointer.at < 2500;
    if (pointerFresh && (input.state === 'idle' || input.state === 'listening')) {
      targetYaw = input.pointer.x * 0.32;
      targetPitch = input.pointer.y * 0.2 + camPitch;
    }
    if (this.reaction?.kind === 'tail') targetYaw = 0.35;
    g.yaw += (targetYaw - g.yaw) * damp(dt, 22);
    g.pitch += (targetPitch - g.pitch) * damp(dt, 22);
    this.headFollow.yaw += (g.yaw * 0.35 - this.headFollow.yaw) * damp(dt, 3);
    this.headFollow.pitch += (g.pitch * 0.3 - this.headFollow.pitch) * damp(dt, 3);
  }
}
