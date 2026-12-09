import * as C from '../sim/constants';
import type { CritterState } from '../sim/critter';
import { RIG_HEIGHT, type BoneName, type CritterRig } from './critter-rig';

/**
 * Procedural poses for the cut-out critter. Angles are degrees, positive is
 * clockwise. For a critter facing right: a limb hanging down swings
 * *forward* with negative angles; the body leans forward with positive ones.
 * Offsets are art px (the rig is ~1190 art px tall).
 */

export type Expression = 'neutral' | 'happy' | 'determined' | 'surprised' | 'scared' | 'pain';

export interface PoseInput {
  state: CritterState;
  /** Ticks in the current state, with sub-tick interpolation. */
  t: number;
  /** Seed for per-critter variation (blinks, sway). */
  seed: number;
  /** Bomb fuse ticks left (0 = none). */
  fuse: number;
  climber: boolean;
}

interface Pose {
  rot: Partial<Record<BoneName, number>>;
  /** Extra offset of a bone from its rest position. */
  off: Partial<Record<BoneName, [number, number]>>;
  /** Scale of the whole rig around the feet. */
  squash: [number, number];
  /** Rotation of the whole rig around the feet. */
  lean: number;
  face: Expression;
  /** 0..1 eye openness. */
  eyes: number;
  hand: Prop | null;
  /** The far hand grabs the near hand's prop (two-handed tools); overrides the far arm's angles. */
  twoHanded: boolean;
  handFar: Prop | null;
  chest: Prop | null;
  overhead: Prop | null;
  /** 0..1 how visible the critter is. */
  alpha: number;
  /** Multiplicative colour, e.g. for burning. */
  tint: number;
}

interface Prop {
  frame: string;
  grip: [number, number];
  rot: number;
  scale: number;
}

const TAU = Math.PI * 2;
const s = Math.sin;
/**
 * Prop rotation is relative to the forearm. A prop drawn upright (handle down)
 * with rot 180 continues straight out of the fist along the forearm; 90 points
 * it forward when the arm hangs down.
 */
const PICKAXE: Prop = { frame: 'props/pickaxe', grip: [190, 365], rot: 0, scale: 1.05 };
const HAMMER: Prop = { frame: 'props/hammer', grip: [118, 360], rot: 0, scale: 0.6 };
const UMBRELLA: Prop = { frame: 'props/umbrella-open', grip: [318, 520], rot: 0, scale: 1.15 };
const BOMB: Prop = { frame: 'props/bomb', grip: [118, 190], rot: 0, scale: 0.7 };
const BADGE: Prop = { frame: 'props/stop-badge', grip: [105, 100], rot: 0, scale: 0.55 };
const ICE_PICK: Prop = { frame: 'props/climbing-pick', grip: [120, 250], rot: -40, scale: 0.55 };

function base(): Pose {
  return {
    rot: {},
    off: {},
    squash: [1, 1],
    lean: 0,
    face: 'neutral',
    eyes: 1,
    hand: null,
    twoHanded: false,
    handFar: null,
    chest: null,
    overhead: null,
    alpha: 1,
    tint: 0xffffff,
  };
}

/** Smooth 0..1..0 pulse at `at` (0..1 phase) with half-width `w`. */
function pulse(phase: number, at: number, w: number): number {
  let d = Math.abs(phase - at);
  d = Math.min(d, 1 - d);
  if (d >= w) return 0;
  const x = 1 - d / w;
  return x * x * (3 - 2 * x);
}

/** Swing that winds up slowly and strikes fast, hitting at phase `hit`. Returns 0 (wound up) .. 1 (struck). */
function strike(phase: number, hit: number): number {
  const p = (phase - hit + 1) % 1; // 0 at the hit
  if (p < 0.15) return 1 - p / 0.15 * 0.2; // follow-through
  const wind = (p - 0.15) / 0.85; // 0..1 winding back up
  return 0.8 * (1 - wind) * (1 - wind) * (1 - wind);
}

function walkLegs(p: Pose, ph: number, amp = 1): void {
  const a = ph * TAU;
  p.rot.legUpperNear = -26 * amp * s(a);
  p.rot.legLowerNear = 32 * amp * Math.max(0, s(a - 1.3));
  p.rot.legUpperFar = 26 * amp * s(a);
  p.rot.legLowerFar = 32 * amp * Math.max(0, s(a + Math.PI - 1.3));
  p.off.body = [0, -16 * amp * Math.abs(s(a))];
}

const ANIMS: Partial<Record<CritterState, (p: Pose, t: number, i: PoseInput) => void>> = {
  walk(p, t, i) {
    const ph = (t / 20) % 1;
    walkLegs(p, ph);
    const a = ph * TAU;
    p.rot.armUpperNear = 22 * s(a);
    p.rot.armLowerNear = -12 - 8 * s(a);
    p.rot.armUpperFar = -22 * s(a);
    p.rot.armLowerFar = -12 + 8 * s(a);
    p.rot.head = 2 * s(a * 2);
    p.rot.tail = 12 * s(a);
    p.lean = 3;
    if (i.fuse > 0) p.face = 'scared';
  },
  fall(p, t) {
    const w = s(t * 0.9);
    p.rot.armUpperNear = -150 + 18 * w;
    p.rot.armLowerNear = -20;
    p.rot.armUpperFar = -140 - 18 * w;
    p.rot.armLowerFar = -20;
    p.rot.legUpperNear = -20 + 10 * w;
    p.rot.legLowerNear = 40;
    p.rot.legUpperFar = 10 - 10 * w;
    p.rot.legLowerFar = 30;
    p.rot.tail = 30;
    p.face = t > 12 ? 'scared' : 'surprised';
  },
  float(p, t) {
    const sway = s(t * 0.08);
    p.rot.armUpperNear = -168;
    p.rot.armLowerNear = 8;
    p.hand = { ...UMBRELLA, rot: 172 + 6 * sway };
    p.rot.armUpperFar = 20 + 8 * sway;
    p.rot.legUpperNear = -12 + 8 * s(t * 0.1);
    p.rot.legLowerNear = 20;
    p.rot.legUpperFar = 6 - 8 * s(t * 0.1);
    p.rot.legLowerFar = 18;
    p.lean = 5 * sway;
    p.face = 'happy';
  },
  climb(p, t) {
    const a = ((t / 24) % 1) * TAU;
    p.lean = 6;
    p.rot.armUpperNear = -150 + 22 * s(a);
    p.rot.armLowerNear = -10;
    p.rot.armUpperFar = -150 - 22 * s(a);
    p.rot.armLowerFar = -10;
    p.rot.legUpperNear = -55 + 25 * s(a + Math.PI);
    p.rot.legLowerNear = 70;
    p.rot.legUpperFar = -55 - 25 * s(a + Math.PI);
    p.rot.legLowerFar = 70;
    p.off.body = [-60, 0];
    p.hand = ICE_PICK;
    p.face = 'determined';
  },
  hoist(p, t) {
    const k = Math.min(1, t / C.HOIST_TICKS);
    p.lean = 6 + 30 * k;
    p.rot.armUpperNear = -150 + 110 * k;
    p.rot.armUpperFar = -150 + 100 * k;
    p.rot.legUpperNear = -70 * (1 - k);
    p.rot.legLowerNear = 80 * (1 - k);
    p.rot.legUpperFar = -40 * (1 - k);
    p.rot.legLowerFar = 60 * (1 - k);
    p.face = 'determined';
  },
  block(p, t) {
    const b = s(t * 0.12);
    p.rot.armUpperNear = -82 + 3 * b;
    p.rot.armLowerNear = -14;
    p.rot.armUpperFar = 78 - 3 * b;
    p.rot.armLowerFar = 14;
    p.rot.legUpperNear = -10;
    p.rot.legUpperFar = 10;
    p.off.body = [0, 4 * b];
    p.chest = BADGE;
    p.face = 'determined';
  },
  build(p, t) {
    const ph = (t % C.BUILD_PERIOD) / C.BUILD_PERIOD;
    const k = strike(ph, 0.5);
    p.lean = 10;
    // Wind up beside the head, not across the face (the near arm draws over the head).
    p.rot.armUpperNear = -88 + 68 * k;
    p.rot.armLowerNear = -40 + 25 * k;
    p.hand = { ...HAMMER, rot: -70 + 20 * k };
    p.rot.armUpperFar = -30;
    p.rot.armLowerFar = -20;
    p.rot.legUpperNear = -24;
    p.rot.legLowerNear = 38;
    p.rot.legUpperFar = 8;
    p.rot.legLowerFar = 28;
    p.off.body = [0, 20];
    p.face = 'determined';
  },
  shrug(p, t) {
    const k = Math.min(1, t / 6);
    p.rot.armUpperNear = -55 * k;
    p.rot.armLowerNear = -70 * k;
    p.rot.armUpperFar = 55 * k;
    p.rot.armLowerFar = 70 * k;
    p.rot.head = 8 * k;
    p.face = 'surprised';
  },
  bash(p, t) {
    const ph = (t % C.BASH_PERIOD) / C.BASH_PERIOD;
    const k = strike(ph, 0.05);
    p.lean = 8 + 6 * k;
    p.rot.armUpperNear = -30 - 60 * k;
    p.rot.armLowerNear = -60 + 55 * k;
    p.rot.armUpperFar = -50 + 20 * k;
    p.rot.armLowerFar = -70;
    walkLegs(p, ((t / C.BASH_PERIOD) % 1) * 0.25, 0.5);
    p.face = 'determined';
  },
  mine(p, t) {
    // Overhead swing ending diagonally down and forward.
    const ph = (t % C.MINE_PERIOD) / C.MINE_PERIOD;
    const k = strike(ph, 0.03);
    p.lean = 12 + 10 * k;
    p.rot.armUpperNear = -195 + 140 * k;
    p.rot.armLowerNear = -25 + 5 * k;
    p.hand = { ...PICKAXE, rot: 150 + 55 * k };
    p.twoHanded = true;
    p.rot.legUpperNear = -30;
    p.rot.legLowerNear = 30;
    p.rot.legUpperFar = 15;
    p.rot.legLowerFar = 20;
    p.face = 'determined';
  },
  dig(p, t) {
    // Overhead swing ending straight down in front of the feet.
    const ph = (t % (C.DIG_PERIOD * 2)) / (C.DIG_PERIOD * 2);
    const k = strike(ph, 0.05);
    p.lean = 10 + 12 * k;
    p.rot.armUpperNear = -185 + 150 * k;
    p.rot.armLowerNear = -20 + 10 * k;
    p.hand = { ...PICKAXE, rot: 150 + 70 * k };
    p.twoHanded = true;
    p.rot.legUpperNear = -20;
    p.rot.legLowerNear = 40;
    p.rot.legUpperFar = 20;
    p.rot.legLowerFar = 30;
    p.off.body = [0, 18];
    p.face = 'determined';
  },
  ohno(p, t) {
    const j = s(t * 2.7) * 10;
    p.off.body = [j, 0];
    p.rot.armUpperNear = -60;
    p.rot.armLowerNear = -70;
    p.rot.armUpperFar = -50;
    p.rot.armLowerFar = -80;
    p.hand = BOMB;
    p.face = 'scared';
  },
  splat(p, t) {
    const k = Math.min(1, t / 4);
    p.squash = [1 + 0.4 * k, 1 - 0.62 * k];
    p.rot.armUpperNear = -90;
    p.rot.armUpperFar = 90;
    p.rot.legUpperNear = -60;
    p.rot.legUpperFar = 60;
    p.alpha = 1 - Math.max(0, (t - 20) / 20);
    p.face = 'pain';
  },
  drown(p, t) {
    const w = s(t * 0.5);
    p.off.body = [0, t * 9];
    p.rot.armUpperNear = -160 + 25 * w;
    p.rot.armUpperFar = -150 - 25 * w;
    p.rot.armLowerNear = -20;
    p.rot.armLowerFar = -20;
    p.alpha = 1 - Math.max(0, (t - 16) / 24);
    p.face = 'scared';
  },
  burn(p, t) {
    const w = s(t * 1.3);
    p.rot.armUpperNear = -150 + 40 * w;
    p.rot.armUpperFar = -140 - 40 * w;
    walkLegs(p, (t / 8) % 1, 0.8);
    const k = Math.min(1, t / 30);
    const c = Math.round(255 - 170 * k);
    p.tint = (255 << 16) | (Math.round(c * 0.8) << 8) | Math.round(c * 0.6);
    p.alpha = 1 - Math.max(0, (t - 24) / 16);
    p.face = 'pain';
  },
  exiting(p, t) {
    const k = Math.min(1, t / C.EXIT_TICKS);
    p.squash = [1 - 0.8 * k, 1 - 0.8 * k];
    p.rot.armUpperNear = -150;
    p.rot.armUpperFar = -140;
    p.alpha = 1 - k * k;
    p.face = 'happy';
  },
};

const ALL_BONES: BoneName[] = [
  'body',
  'torso',
  'tail',
  'head',
  'earNear',
  'earFar',
  'beanie',
  'armUpperNear',
  'armLowerNear',
  'armUpperFar',
  'armLowerFar',
  'legUpperNear',
  'legLowerNear',
  'legUpperFar',
  'legLowerFar',
];

/**
 * Poses `rig` for the given critter state. `dir` flips it to face left;
 * `scale` is screen units per sim px (1 when drawn inside the level layer).
 */
export function poseCritter(rig: CritterRig, input: PoseInput, dir: 1 | -1, scale = 1): void {
  rig.syncDetail();
  const p = base();
  ANIMS[input.state]?.(p, input.t, input);
  if (input.fuse > 0 && input.state !== 'ohno') {
    p.overhead = { ...BOMB, scale: 0.55, rot: 8 * s(input.t * 0.6) };
  }

  // Idle life: blink every few seconds, tail and ears never fully still.
  const time = input.t + input.seed * 37;
  if (p.face !== 'happy' && p.face !== 'pain') {
    const cyc = time % 150;
    if (cyc < 4) p.eyes = 0.1;
  }
  p.rot.tail = (p.rot.tail ?? 0) + 6 * s(time * 0.07);
  p.rot.earNear = (p.rot.earNear ?? 0) + 3 * s(time * 0.05);
  p.rot.earFar = (p.rot.earFar ?? 0) - 3 * s(time * 0.05 + 1);

  for (const name of ALL_BONES) {
    const b = rig.bone(name);
    b.node.rotation = ((p.rot[name] ?? 0) * Math.PI) / 180;
    const o = p.off[name];
    b.node.position.set(b.restX + (o ? o[0] : 0), b.restY + (o ? o[1] : 0));
  }
  if (p.twoHanded) reachFarHand(rig);
  const k = (scale * C.BODY_H) / RIG_HEIGHT;
  rig.root.scale.set(k * dir * p.squash[0], k * p.squash[1]);
  rig.root.rotation = ((p.lean * dir) * Math.PI) / 180;
  rig.root.alpha = p.alpha;
  rig.root.tint = p.tint;

  rig.setFrame('eyeNear', `face/${p.face}-eye`);
  rig.setFrame('eyeFar', `face/${p.face}-eye`);
  rig.setFrame('mouth', `face/${p.face}-mouth`);
  for (const e of ['eyeNear', 'eyeFar'] as const) {
    const b = rig.bone(e);
    b.node.scale.set(b.restSX, b.restSY * p.eyes);
  }

  const prop = (at: BoneName, pr: Prop | null) => rig.setProp(at, pr?.frame ?? null, pr?.grip, pr?.rot ?? 0, pr?.scale ?? 1);
  prop('handNear', p.hand);
  prop('handFar', p.handFar);
  prop('chest', p.chest);
  prop('overhead', p.overhead);
}

type V = [number, number];
const rotV = (v: V, r: number): V => [v[0] * Math.cos(r) - v[1] * Math.sin(r), v[0] * Math.sin(r) + v[1] * Math.cos(r)];
const posOf = (rig: CritterRig, n: BoneName): V => [rig.bone(n).node.position.x, rig.bone(n).node.position.y];

/** Two-bone IK: bends the far arm so its hand lands on the near hand (both in the body's frame). */
function reachFarHand(rig: CritterRig): void {
  const rU = rig.bone('armUpperNear').node.rotation;
  const rL = rig.bone('armLowerNear').node.rotation;
  const lower = rotV(posOf(rig, 'handNear'), rL);
  const elbow = posOf(rig, 'armLowerNear');
  const fromShoulder = rotV([elbow[0] + lower[0], elbow[1] + lower[1]], rU);
  const sN = posOf(rig, 'armUpperNear');
  // Aim a little short of the near fist so the far fist sits just above it on the handle.
  const target: V = [sN[0] + fromShoulder[0] * 0.92, sN[1] + fromShoulder[1] * 0.92];

  const sF = posOf(rig, 'armUpperFar');
  const a = posOf(rig, 'armLowerFar');
  const b = posOf(rig, 'handFar');
  const la = Math.hypot(...a);
  const lb = Math.hypot(...b);
  const d: V = [target[0] - sF[0], target[1] - sF[1]];
  const dl = Math.min(Math.max(Math.hypot(...d), Math.abs(la - lb) + 1), la + lb - 1);
  const cosT = (dl * dl - la * la - lb * lb) / (2 * la * lb);
  const theta = Math.acos(Math.max(-1, Math.min(1, cosT)));
  // Bend the elbow the same way as the near arm's.
  const sign = rL <= 0 ? -1 : 1;
  const lowerRot = sign * theta + Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]);
  const v = rotV(b, lowerRot);
  const reach: V = [a[0] + v[0], a[1] + v[1]];
  rig.bone('armUpperFar').node.rotation = Math.atan2(d[1], d[0]) - Math.atan2(reach[1], reach[0]);
  rig.bone('armLowerFar').node.rotation = lowerRot;
}
