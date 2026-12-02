import type { ConversationState } from '@/store/app-store';
import type { Reaction } from './signals';

/** Facial / body expression parameters. 0 is neutral for every field. */
export interface Expression {
  smile: number;
  mouthOpen: number;
  mouthRound: number;
  /** 0 = open eyes, 1 = closed upper lids. */
  lidUpper: number;
  /** 0 = rest, 1 = lower lids pushed up (happy squint). */
  lidLower: number;
  /** 0 = normal, 1 = wide eyes (+15%). */
  eyeScale: number;
  browRaise: number;
  /** >0 worried (inner ends up), <0 determined. */
  browTilt: number;
  /** Left brow up / right brow down (curious). */
  browAsym: number;
  headTilt: number;
  headPitch: number;
  headYaw: number;
  lean: number;
  /** >0 ears forward/up, <0 flattened back. */
  earPerk: number;
  blush: number;
  tailEnergy: number;
  gemGlow: number;
  /** Arm poses (0..1). */
  think: number;
  hug: number;
}

export const NEUTRAL: Expression = {
  smile: 0,
  mouthOpen: 0,
  mouthRound: 0,
  lidUpper: 0,
  lidLower: 0,
  eyeScale: 0,
  browRaise: 0,
  browTilt: 0,
  browAsym: 0,
  headTilt: 0,
  headPitch: 0,
  headYaw: 0,
  lean: 0,
  earPerk: 0,
  blush: 0,
  tailEnergy: 0,
  gemGlow: 0,
  think: 0,
  hug: 0,
};

const preset = (p: Partial<Expression>): Expression => ({ ...NEUTRAL, ...p });

/** Base expression per conversation state. */
export const STATE_EXPRESSIONS: Record<ConversationState, Expression> = {
  // Friendly & relaxed.
  idle: preset({ smile: 0.4, lidUpper: 0.06, earPerk: 0.1, blush: 0.25, tailEnergy: 0.3, gemGlow: 0.2 }),
  // Curious anticipation.
  connecting: preset({ smile: 0.25, browAsym: 0.5, browRaise: 0.2, headTilt: 0.12, earPerk: 0.6, tailEnergy: 0.45, gemGlow: 0.5 }),
  // Attentive: wide eyes, ears forward, leaning in.
  listening: preset({ smile: 0.3, eyeScale: 0.35, browRaise: 0.35, headTilt: 0.1, lean: 0.05, earPerk: 1, blush: 0.2, tailEnergy: 0.35, gemGlow: 0.7 }),
  // Pondering: eyes up, one brow raised, paw to chin.
  thinking: preset({ smile: 0.08, mouthRound: 0.12, lidUpper: 0.15, browAsym: 0.7, browRaise: 0.15, headTilt: -0.14, headPitch: -0.05, earPerk: 0.25, tailEnergy: 0.6, gemGlow: 0.9, think: 1 }),
  // Happy & expressive while talking.
  speaking: preset({ smile: 0.45, browRaise: 0.15, earPerk: 0.45, blush: 0.35, tailEnergy: 0.7, gemGlow: 1 }),
  // A little sad: droopy ears, worried brows.
  disconnected: preset({ smile: 0, lidUpper: 0.3, browTilt: 0.7, headPitch: 0.1, earPerk: -0.8, tailEnergy: 0.1 }),
};

export interface ReactionSpec {
  duration: number;
  expression: Partial<Expression>;
}

/** Tap / greeting reactions layered over the state expression. */
export const REACTIONS: Record<Reaction, ReactionSpec> = {
  // Head pat: blissful closed eyes, flattened ears, big blush (and a purr shake).
  pat: { duration: 1.7, expression: { lidUpper: 1, lidLower: 0.35, smile: 1, blush: 1, earPerk: -0.9, headTilt: 0.18 } },
  // Nose boop: surprised.
  boop: { duration: 1.1, expression: { eyeScale: 1, browRaise: 1, mouthOpen: 0.45, mouthRound: 0.7, headPitch: -0.12, earPerk: 1 } },
  ear: { duration: 0.9, expression: { browAsym: 0.8, eyeScale: 0.4, headTilt: 0.15 } },
  // Belly tickle: giggles.
  tickle: { duration: 1.5, expression: { lidUpper: 0.95, lidLower: 0.45, smile: 1, mouthOpen: 0.35, blush: 0.9, hug: 1 } },
  tail: { duration: 1.3, expression: { eyeScale: 0.7, browRaise: 0.8, headYaw: 0.45, tailEnergy: 1 } },
  highfive: { duration: 1.7, expression: { smile: 0.9, eyeScale: 0.3, browRaise: 0.4, blush: 0.5 } },
  sparkle: { duration: 1.2, expression: { smile: 0.8, eyeScale: 0.6, gemGlow: 3, browRaise: 0.5 } },
  hello: { duration: 1.9, expression: { smile: 0.9, eyeScale: 0.3, browRaise: 0.5, earPerk: 1, blush: 0.4 } },
};

/** Smoothly moves `current` toward `target` (frame-rate independent). */
export function blendExpression(current: Expression, target: Expression, dt: number, rate = 5): Expression {
  const k = 1 - Math.exp(-rate * dt);
  const out = { ...current };
  for (const key of Object.keys(NEUTRAL) as Array<keyof Expression>) {
    out[key] = current[key] + (target[key] - current[key]) * k;
  }
  return out;
}

/** Adds `weight` of a reaction on top of a base expression. */
export function layerExpression(base: Expression, layer: Partial<Expression>, weight: number): Expression {
  if (weight <= 0) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(layer) as Array<[keyof Expression, number]>) {
    out[key] = base[key] + (value - base[key]) * weight;
  }
  return out;
}

/** Attack / hold / release envelope (0..1) for a reaction at time `t` of `duration`. */
export function reactionEnvelope(t: number, duration: number): number {
  if (t < 0 || t > duration) return 0;
  const attack = Math.min(0.18, duration * 0.2);
  const release = Math.min(0.45, duration * 0.35);
  if (t < attack) return easeOut(t / attack);
  if (t > duration - release) return easeOut((duration - t) / release);
  return 1;
}

export const easeOut = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

/**
 * Natural blinking: random 2–5.5 s intervals, occasional double blinks,
 * a faster rhythm while speaking. Returns lid closure 0..1.
 */
export class BlinkScheduler {
  private next: number;
  private start = -10;
  private double = false;

  constructor(private readonly random: () => number = Math.random, now = 0) {
    this.next = now + 1.2 + random() * 2;
  }

  update(time: number, speaking: boolean): number {
    if (time >= this.next) {
      this.start = time;
      this.double = this.random() < 0.18;
      const interval = speaking ? 1.6 + this.random() * 2.4 : 2 + this.random() * 3.5;
      this.next = time + interval + (this.double ? 0.35 : 0);
    }
    const t = time - this.start;
    const single = (x: number) => (x < 0 || x > 0.17 ? 0 : x < 0.06 ? x / 0.06 : x < 0.08 ? 1 : 1 - (x - 0.08) / 0.09);
    return Math.max(single(t), this.double ? single(t - 0.24) : 0);
  }
}

/** Maps the tapped mesh name to a reaction and side. */
export function reactionForPart(name: string): { kind: Reaction; side: 1 | -1 } {
  const side: 1 | -1 = /R\d*$/.test(name) ? -1 : 1;
  if (/Ear/.test(name)) return { kind: 'ear', side };
  if (/Nose|Muzzle|Chin|Mouth|Lip|Tongue|Teeth|Whisker/.test(name)) return { kind: 'boop', side };
  if (/Tail/.test(name)) return { kind: 'tail', side: 1 };
  if (/Paw|Bean|Forearm|UpperArm/.test(name)) return { kind: 'highfive', side };
  if (/Gem|Collar/.test(name)) return { kind: 'sparkle', side };
  if (/Body|Haunch|Foot/.test(name)) return { kind: 'tickle', side };
  return { kind: 'pat', side };
}
