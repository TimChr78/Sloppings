import * as C from '../sim/constants';
import type { CritterState } from '../sim/critter';
import { RIG_HEIGHT, type BoneName, type CritterRig } from './critter-rig';

/**
 * Procedural poses for the cut-out critter. Angles are degrees, positive is
 * clockwise. For a critter facing right: a limb hanging down swings
 * *forward* with negative angles; the body leans forward with positive ones.
 * Offsets are art px (the rig is ~1890 art px tall).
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
  /**
   * Two-handed tool swing: the far arm is hidden. Seen from the side it would sit behind the body,
   * and drawing it reaching round the head or chest reads as an extra pair of arms.
   */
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
  /** Drawn over the paw (held in the palm) instead of behind it (a handle in the fist). */
  front?: boolean;
}

const TAU = Math.PI * 2;
const s = Math.sin;
/**
 * Held props are drawn upright (head up, handle down) and `grip` is where the
 * fist closes on the handle. Their rotation is relative to the arm: at 90 the
 * handle leaves the fist at a right angle, pointing forward when the arm hangs
 * and straight up when the arm points forward, as in a real fist grip. Swings
 * flex the wrist a little past that (up to ~140) at the moment of impact.
 */
const PICKAXE: Prop = { frame: 'props/pickaxe', grip: [169, 324], rot: 90, scale: 1.68 };
const HAMMER: Prop = { frame: 'props/hammer', grip: [102, 317], rot: 90, scale: 1.29 };
const UMBRELLA: Prop = { frame: 'props/umbrella-open', grip: [210, 367], rot: 0, scale: 2.44 };
const BOMB: Prop = { frame: 'props/bomb', grip: [116, 198], rot: 0, scale: 1.01, front: true };
const BADGE: Prop = { frame: 'props/stop-badge', grip: [127, 127], rot: 0, scale: 0.66 };
/** Drawn leaning ~40° clockwise on its sheet, so its rotations come out ~40° more forward than the others'. */
const ICE_PICK: Prop = { frame: 'props/climbing-pick', grip: [108, 299], rot: 0, scale: 0.89 };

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
    p.rot.tail = 10 * s(a);
    p.rot.tailMid = 10 * s(a - 0.9);
    p.rot.tailTip = 12 * s(a - 1.8);
    p.rot.beanieCrown = -3 * s(a * 2 - 1.2);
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
    p.rot.tailMid = 15 + 8 * s(t * 0.9 - 1);
    p.rot.tailTip = 15 + 10 * s(t * 0.9 - 2);
    p.rot.beanieCrown = -8 + 3 * s(t * 0.9 - 1.5);
    p.face = t > 12 ? 'scared' : 'surprised';
  },
  float(p, t) {
    const sway = s(t * 0.08);
    // Forearm forward and a little up, shaft straight up out of the fist.
    p.rot.armUpperNear = -100;
    p.rot.armLowerNear = 0;
    p.hand = { ...UMBRELLA, rot: 100 + 6 * sway };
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
    // Paws on the wall ahead, alternating pulls (the head is too big for arms to reach over it).
    p.rot.armUpperNear = -100 + 15 * s(a);
    p.rot.armLowerNear = 0;
    p.rot.armUpperFar = -100 - 15 * s(a);
    p.rot.armLowerFar = 0;
    p.rot.legUpperNear = -55 + 25 * s(a + Math.PI);
    p.rot.legLowerNear = 70;
    p.rot.legUpperFar = -55 - 25 * s(a + Math.PI);
    p.rot.legLowerFar = 70;
    p.off.body = [-60, 0];
    // Pick held at a right angle to the arm, head up against the wall.
    p.hand = { ...ICE_PICK, rot: 100 };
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
    // Arms spread: near arm out behind, far arm out in front (the 3/4 view puts "forward" across the chest).
    p.rot.armUpperNear = 70 - 3 * b;
    p.rot.armLowerNear = 0;
    p.rot.armUpperFar = -75 + 3 * b;
    p.rot.armLowerFar = 0;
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
    // Low swing in front of the body, down onto the plank.
    // The near arm crosses the face in this 3/4 view, so the hammer tips forward, away from it.
    p.rot.armUpperNear = -78 + 62 * k;
    p.rot.armLowerNear = 0;
    p.hand = { ...HAMMER, rot: 120 + 30 * k };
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
    p.rot.armUpperNear = -35 * k;
    p.rot.armLowerNear = -25 * k;
    p.rot.armUpperFar = 35 * k;
    p.rot.armLowerFar = 25 * k;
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
    p.rot.armUpperNear = -185 + 165 * k;
    p.rot.armLowerNear = 0;
    p.hand = { ...PICKAXE, rot: 85 + 55 * k };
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
    p.rot.armUpperNear = -180 + 180 * k;
    p.rot.armLowerNear = 0;
    p.hand = { ...PICKAXE, rot: 80 + 70 * k };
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

/**
 * The forearms are drawn angled forward (paw ahead of the elbow), so at
 * rotation 0 they point this many degrees forward of straight down. Poses are
 * written as if a straight arm hangs at 0; this cancels the drawn angle (and
 * props in the hand are turned back by the same amount).
 */
const ARM_BEND: Partial<Record<BoneName, number>> = { armLowerNear: 43, armLowerFar: 36 };

const ALL_BONES: BoneName[] = [
  'body',
  'pelvis',
  'torso',
  'neck',
  'tail',
  'tailMid',
  'tailTip',
  'head',
  'earFar',
  'beanie',
  'beanieCrown',
  'armUpperNear',
  'armLowerNear',
  'armUpperFar',
  'armLowerFar',
  'legUpperNear',
  'legLowerNear',
  'legUpperFar',
  'legLowerFar',
  'footNear',
  'footFar',
  'handNear',
  'handFar',
];

/**
 * How much the feet keep their soles flat on the ground (0 = they turn with the shin). Walking
 * keeps some roll, so the step still lifts off the heel; in the air the feet just hang.
 */
const FOOT_PLANT: Partial<Record<CritterState, number>> = {
  walk: 0.6,
  bash: 0.6,
  burn: 0.5,
  block: 1,
  build: 1,
  shrug: 1,
  mine: 1,
  dig: 1,
  ohno: 1,
  exiting: 1,
};

/**
 * Poses `rig` for the given critter state. `dir` flips it to face left;
 * `scale` is screen units per sim px (1 when drawn inside the level layer).
 */
export function poseCritter(rig: CritterRig, input: PoseInput, dir: 1 | -1, scale = 1): void {
  rig.syncDetail();
  const p = base();
  ANIMS[input.state]?.(p, input.t, input);
  if (input.fuse > 0 && input.state !== 'ohno') {
    p.overhead = { ...BOMB, scale: 0.8, rot: 8 * s(input.t * 0.6) };
  }

  // Idle life: blink every few seconds; tail, ear and beanie never fully still.
  const time = input.t + input.seed * 37;
  if (p.face !== 'happy' && p.face !== 'pain') {
    const cyc = time % 150;
    if (cyc < 4) p.eyes = 0.1;
  }
  // The tail chain carries each motion on to the next bone a little later, so it waves.
  const tw = time * 0.07;
  const tail = p.rot.tail ?? 0;
  p.rot.tail = tail + 5 * s(tw);
  p.rot.tailMid = (p.rot.tailMid ?? 0) + 0.6 * tail + 7 * s(tw - 0.9);
  p.rot.tailTip = (p.rot.tailTip ?? 0) + 0.5 * tail + 9 * s(tw - 1.8);
  p.rot.earFar = (p.rot.earFar ?? 0) - 3 * s(time * 0.05 + 1);
  // The crown of the beanie trails the head a beat behind.
  p.rot.beanieCrown = (p.rot.beanieCrown ?? 0) - 0.7 * (p.rot.head ?? 0) + 1.5 * s(time * 0.09);

  // Feet: undo the leg's rotation (and the lean) so the soles stay on the ground.
  const plant = FOOT_PLANT[input.state] ?? 0;
  const deg = (r: number) => (r * 180) / Math.PI;
  for (const [foot, upper, lower] of [
    ['footNear', 'legUpperNear', 'legLowerNear'],
    ['footFar', 'legUpperFar', 'legLowerFar'],
  ] as const) {
    if (p.rot[foot] !== undefined || plant === 0) continue;
    const leg = (p.rot[upper] ?? 0) + (p.rot[lower] ?? 0) + deg(rig.bone(upper).restRot + rig.bone(lower).restRot);
    p.rot[foot] = -plant * (leg + p.lean);
  }

  for (const name of ALL_BONES) {
    const b = rig.bone(name);
    b.node.rotation = b.restRot + (((p.rot[name] ?? 0) + (ARM_BEND[name] ?? 0)) * Math.PI) / 180;
    const o = p.off[name];
    b.node.position.set(b.restX + (o ? o[0] : 0), b.restY + (o ? o[1] : 0));
  }
  rig.bone('armUpperFar').node.visible = !p.twoHanded;
  rig.updateSkins();
  const k = (scale * C.BODY_H) / RIG_HEIGHT;
  rig.root.scale.set(k * dir * p.squash[0], k * p.squash[1]);
  rig.root.rotation = ((p.lean * dir) * Math.PI) / 180;
  rig.root.alpha = p.alpha;
  rig.root.tint = p.tint;

  // Side view: one eye; the smile and nose are part of the head art.
  rig.setFrame('eyeNear', `face/${p.face}-eye`);
  const eye = rig.bone('eyeNear');
  eye.node.scale.set(eye.restSX, eye.restSY * p.eyes);

  const prop = (at: BoneName, pr: Prop | null, unbend = 0) =>
    rig.setProp(at, pr?.frame ?? null, pr?.grip, (pr?.rot ?? 0) - unbend, pr?.scale ?? 1, pr?.front ?? false);
  prop('gripNear', p.hand, ARM_BEND.armLowerNear);
  prop('gripFar', p.handFar, ARM_BEND.armLowerFar);
  prop('chest', p.chest);
  prop('overhead', p.overhead);
}

