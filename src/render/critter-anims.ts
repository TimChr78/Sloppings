import * as C from '../sim/constants';
import type { CritterState } from '../sim/critter';
import { RIG_HEIGHT, type BoneName, type CritterRig } from './critter-rig';

/**
 * Procedural poses for the cut-out critter. Angles are degrees, positive is
 * clockwise. For a critter facing right: a limb hanging down swings
 * *forward* with negative angles; the body and torso lean forward with
 * positive ones; knees bend backward with positive angles; elbows bend
 * forward/upward with negative angles. Offsets are art px (~1862 art px tall).
 */

export type Expression = 'neutral' | 'happy' | 'determined' | 'surprised' | 'scared' | 'pain';
type HandPose = 'relax' | 'fist' | 'open';

export interface PoseInput {
  state: CritterState;
  /** Ticks in the current state, with sub-tick interpolation. */
  t: number;
  /** Seed for per-critter variation (blinks, sway). */
  seed: number;
  /** Bomb fuse ticks left (0 = none). */
  fuse: number;
  climber: boolean;
  floater?: boolean;
}

interface PropSpark {
  /** Offset from the prop's grip point, in art px of the prop. */
  dx: number;
  dy: number;
  scale: number;
  rotDeg: number;
  alpha: number;
}

interface Prop {
  frame: string;
  grip: [number, number];
  rot: number;
  scale: number;
  scaleX?: number;
  scaleY?: number;
  /** Drawn over the paw (held in the palm) instead of behind it (a handle in the fist). */
  front?: boolean;
  spark?: PropSpark | null;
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
  handPoseNear: HandPose;
  handPoseFar: HandPose;
  hand: Prop | null;
  /**
   * Two-handed tool swing: hides the far arm so it never looks like a stray
   * extra limb sticking out behind the chest.
   */
  twoHanded: boolean;
  handFar: Prop | null;
  chest: Prop | null;
  overhead: Prop | null;
  /** 0..1 how visible the critter is. */
  alpha: number;
  /** Multiplicative colour, e.g. for burning or portal glow. */
  tint: number;
  /** Optional full-body front-facing sprite (replaces side-profile rig for Blocker). */
  frontSprite: string | null;
  /** Soft ground shadow alpha and horizontal scale. */
  shadowAlpha: number;
  shadowScale: number;
  shadowY: number;
}

const TAU = Math.PI * 2;
const s = Math.sin;
const c = Math.cos;

/**
 * Held props are drawn upright (head up, handle down) and `grip` is where the
 * fist closes on the handle. Rotation is relative to the forearm (with ARM_BEND
 * cancelled): at 90 the handle leaves the fist at a right angle.
 */
const PICKAXE: Prop = { frame: 'props/pickaxe', grip: [169, 324], rot: 90, scale: 1.72 };
/** Upright D-handle explorer shovel (blade at bottom, D-handle at top); gripped on the upper shaft. */
const SHOVEL: Prop = { frame: 'props/shovel', grip: [60, 145], rot: 0, scale: 1.72 };
const HAMMER: Prop = { frame: 'props/hammer', grip: [102, 317], rot: 90, scale: 1.32 };
const UMBRELLA_OPEN: Prop = { frame: 'props/umbrella-open', grip: [210, 392], rot: 0, scale: 2.38 };
const UMBRELLA_CLOSING: Prop = { frame: 'props/umbrella-closing', grip: [110, 392], rot: 0, scale: 2.38 };
const PLANK: Prop = { frame: 'props/plank', grip: [120, 62], rot: 0, scale: 1.6, front: true };
const BOMB: Prop = { frame: 'props/bomb', grip: [116, 198], rot: 0, scale: 1.08, front: true };
const ICE_PICK: Prop = { frame: 'props/climbing-pick', grip: [122, 310], rot: 0, scale: 1.12 };

/** Bomb fuse tip offset from BOMB.grip in art px of props/bomb. */
const BOMB_FUSE_TIP: [number, number] = [112, -176];

function base(): Pose {
  return {
    rot: {},
    off: {},
    squash: [1, 1],
    lean: 0,
    face: 'neutral',
    eyes: 1,
    handPoseNear: 'relax',
    handPoseFar: 'relax',
    hand: null,
    twoHanded: false,
    handFar: null,
    chest: null,
    overhead: null,
    alpha: 1,
    tint: 0xffffff,
    frontSprite: null,
    shadowAlpha: 0.45,
    shadowScale: 1,
    shadowY: 12,
  };
}

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

function smoothstep(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

/**
 * Anticipation + fast strike curve hitting cleanly at `hit` (0..1 phase).
 * Returns 0 (full wind-up) .. 1 (moment of impact), with brief follow-through
 * before winding smoothly back up for the next hit.
 */
function strike(phase: number, hit: number): number {
  const p = (phase - hit + 1) % 1; // 0 at impact
  if (p < 0.14) return 1 - (p / 0.14) * 0.12; // hold & follow-through at impact
  if (p < 0.72) {
    // Smooth wind-up back to 0
    const u = (p - 0.14) / 0.58;
    return 0.88 * (1 - smoothstep(u));
  }
  // Explosive snap down into the hit (cubic ease-in)
  const u = (p - 0.72) / 0.28;
  return u * u * u;
}

/** Flickering fuse spark attached to the bomb's fuse tip. */
function fuseSpark(t: number, urgent = false): PropSpark {
  const f = 0.5 + 0.5 * s(t * 3.1) * c(t * 5.3);
  const boost = urgent ? 1.35 : 1;
  return {
    dx: BOMB_FUSE_TIP[0],
    dy: BOMB_FUSE_TIP[1],
    scale: (0.48 + 0.28 * f) * boost,
    rotDeg: (t * 47) % 360,
    alpha: 0.82 + 0.18 * f,
  };
}

/** Natural heel-to-toe explorer walk legs with knee cushioning and double-bounce bob. */
function walkLegs(p: Pose, ph: number, amp = 1): void {
  const a = ph * TAU;
  const strideNear = s(a);
  const strideFar = -strideNear;
  p.rot.legUpperNear = -28 * amp * strideNear;
  // Bend knee during swing-through (passing) and slight cushion on contact
  p.rot.legLowerNear = (38 * Math.max(0, s(a - 1.15)) + 10 * Math.max(0, s(a + 0.7))) * amp;
  p.rot.legUpperFar = -28 * amp * strideFar;
  p.rot.legLowerFar = (38 * Math.max(0, s(a + Math.PI - 1.15)) + 10 * Math.max(0, s(a + Math.PI + 0.7))) * amp;
  // Double-frequency vertical bounce: lowest on wide contact, highest on passing
  const bob = -24 * amp * Math.abs(c(a));
  p.off.body = [0, bob];
  p.shadowScale = 1 - 0.12 * amp * Math.abs(c(a));
}

const ANIMS: Partial<Record<CritterState, (p: Pose, t: number, i: PoseInput) => void>> = {
  walk(p, t, i) {
    const ph = (t / 20) % 1;
    walkLegs(p, ph);
    const a = ph * TAU;
    // Counter-swinging arms with natural bent elbows and wrist follow-through
    p.rot.armUpperNear = 26 * s(a) - 4;
    p.rot.armLowerNear = -22 - 14 * Math.max(0, -s(a - 0.3));
    p.rot.handNear = -8 * s(a - 0.5);
    p.rot.armUpperFar = -26 * s(a) - 4;
    p.rot.armLowerFar = -22 - 14 * Math.max(0, s(a - 0.3));
    p.rot.handFar = 8 * s(a - 0.5);
    // Subtle torso pitch and eager head nod
    p.rot.torso = 4 + 2.5 * Math.abs(s(a));
    p.rot.head = -2 + 3.5 * s(a * 2 - 0.5);
    // Playful counter-swaying tail
    p.rot.tail = 10 * s(a - 0.4);
    p.rot.tailMid = 12 * s(a - 1.2);
    p.rot.tailTip = 15 * s(a - 2.0);
    p.lean = 2;
    if (i.fuse > 0) {
      p.face = i.fuse < C.TICK_RATE * 2 ? 'scared' : 'surprised';
      // Hurried, tense posture when carrying a lit countdown
      p.rot.head = -6 + 6 * s(t * 0.45);
      p.rot.torso = 7 + 3 * s(a * 2);
    }
  },

  fall(p, t) {
    // Windmilling arms high overhead (slightly behind ear so the face stays 100% readable and clear of the backpack).
    const w = s(t * 0.55);
    const w2 = c(t * 0.55);
    p.rot.torso = -5 + 4 * w2;
    p.rot.armUpperNear = 166 + 18 * w;
    p.rot.armLowerNear = -10 - 10 * w2;
    p.rot.handNear = -12 * w;
    p.rot.armUpperFar = -146 - 20 * w;
    p.rot.armLowerFar = -18 + 10 * w2;
    // Asymmetric frantic pedaling legs
    p.rot.legUpperNear = -24 + 24 * s(t * 0.65);
    p.rot.legLowerNear = 48 + 18 * c(t * 0.65);
    p.rot.legUpperFar = -14 - 24 * s(t * 0.65);
    p.rot.legLowerFar = 42 - 18 * c(t * 0.65);
    // Looking down in panic
    p.rot.head = 12 + 5 * w2;
    // Tail streaming upward behind in the air rush
    p.rot.tail = 42 + 8 * w;
    p.rot.tailMid = 26 + 10 * s(t * 0.65 - 0.9);
    p.rot.tailTip = 22 + 12 * s(t * 0.65 - 1.8);
    p.squash = [0.95, 1.06];
    p.shadowAlpha = 0;
    p.face = t > 10 ? 'scared' : 'surprised';
  },

  float(p, t) {
    const openK = clamp01(t / 7);
    const sway = s(t * 0.09);
    const lagSway = s(t * 0.09 - 0.8);
    // Pop-open bounce when the umbrella snaps open at t = 0..8
    const pop = t < 12 ? Math.exp(-t * 0.32) * s(t * 0.9) : 0;

    p.lean = 7 * sway;
    p.rot.torso = -4 + 2 * sway;
    // Arm extended comfortably forward-up so the shaft clears the muzzle and the canopy clears the beanie with headroom
    p.rot.armUpperNear = -100 + 5 * sway - 8 * pop;
    p.rot.armLowerNear = -16 - 4 * sway;
    p.rot.handNear = -10 + 6 * sway;
    // Balance arm trailing gently behind
    p.rot.armUpperFar = 24 + 10 * lagSway;
    p.rot.armLowerFar = -28 - 8 * lagSway;

    // Gentle dangling feet with pendulum phase lag
    p.rot.legUpperNear = -14 + 12 * lagSway;
    p.rot.legLowerNear = 28 + 8 * Math.max(0, lagSway);
    p.rot.legUpperFar = 8 + 12 * lagSway;
    p.rot.legLowerFar = 24 + 8 * Math.max(0, -lagSway);

    p.rot.head = -6 + 4 * sway;
    p.rot.tail = 18 + 14 * lagSway;
    p.rot.tailMid = 14 + 16 * s(t * 0.09 - 1.5);
    p.rot.tailTip = 12 + 18 * s(t * 0.09 - 2.3);
    p.squash = [1 - 0.06 * pop, 1 + 0.08 * pop];
    p.shadowAlpha = 0;

    // Show umbrella-closing popping open into umbrella-open during the first few ticks!
    const armWorld = 4 + (p.rot.armUpperNear ?? 0) + (p.rot.armLowerNear ?? 0) + (p.rot.handNear ?? 0);
    if (openK < 0.45) {
      const k = openK / 0.45;
      p.hand = {
        ...UMBRELLA_CLOSING,
        rot: -armWorld + 4 * sway,
        scaleX: 0.9 + 0.35 * k,
        scaleY: 1.05 - 0.05 * k,
      };
    } else {
      p.hand = {
        ...UMBRELLA_OPEN,
        rot: -armWorld + 6 * sway,
        scaleX: 1 + 0.14 * pop,
        scaleY: 1 - 0.12 * pop,
      };
    }
    p.handPoseNear = 'fist';
    p.face = openK < 0.4 ? 'surprised' : 'happy';
  },

  climb(p, t) {
    // True alternating rock-climbing cycle: reach high ahead -> bite ice pick -> pull down!
    const ph = (t / 24) % 1;
    const a = ph * TAU;
    const pullNear = s(a); // +1 reaching high up, -1 pulling down
    const pullFar = -pullNear;

    // Vertical heave on each arm pull (double frequency)
    const heave = -42 * Math.abs(s(a));
    p.off.body = [-85, heave];
    p.lean = 5;
    p.rot.torso = 8 + 4 * c(a * 2);
    // Look up toward the handholds ahead
    p.rot.head = -18 + 4 * s(a * 2);

    // Near arm reaches cleanly ahead onto the cliff wall (never crossing back over the cheek!)
    p.rot.armUpperNear = -104 - 28 * pullNear;
    p.rot.armLowerNear = -14 + 10 * pullNear;
    p.rot.handNear = 10 * pullNear;
    p.off.armUpperNear = [30 + 18 * pullNear, -12 * pullNear];

    // Far arm alternates oppositely
    p.rot.armUpperFar = -104 - 28 * pullFar;
    p.rot.armLowerFar = -16 + 12 * pullFar;

    // Contralateral legs: when near arm reaches up, far knee drives up & near leg pushes down
    p.rot.legUpperNear = -48 + 32 * pullNear;
    p.rot.legLowerNear = 64 - 22 * pullNear;
    p.rot.legUpperFar = -48 + 32 * pullFar;
    p.rot.legLowerFar = 64 - 22 * pullFar;

    // Tail swings smoothly for balance against the cliff
    p.rot.tail = 24 + 10 * s(a);
    p.rot.tailMid = 14 + 12 * s(a - 0.8);
    p.rot.tailTip = 10 + 14 * s(a - 1.6);

    // Orient ice pick so the curved serrated blade bites forward into the wall
    const armWorld = 4 + (p.rot.armUpperNear ?? 0) + (p.rot.armLowerNear ?? 0) + (p.rot.handNear ?? 0);
    p.hand = { ...ICE_PICK, rot: -armWorld + 24 - 18 * pullNear };
    p.handPoseNear = 'fist';
    p.handPoseFar = 'fist';
    p.shadowAlpha = 0;
    p.face = 'determined';
  },

  hoist(p, t) {
    // 3-beat mantle over the top edge of a cliff (HOIST_TICKS = 12):
    // Hands plant at chest/ledge height (clear of the face!) and press down as knees tuck over.
    const k = clamp01(t / C.HOIST_TICKS);
    const pull = smoothstep(k / 0.42);
    const mantle = smoothstep((k - 0.32) / 0.44);
    const stand = smoothstep((k - 0.7) / 0.3);

    p.off.body = [-85 * (1 - mantle), -68 * Math.sin(k * Math.PI)];
    p.lean = 6 * (1 - stand);
    p.rot.torso = 22 * Math.sin(k * Math.PI) + 4 * stand;
    p.rot.head = -14 * (1 - pull) + 10 * Math.sin(k * Math.PI);

    // Press hands downward from chest height onto the ledge (never blocking the face!)
    p.rot.armUpperNear = -86 + 108 * mantle - 22 * stand;
    p.rot.armLowerNear = -14 - 18 * Math.sin(k * Math.PI);
    p.rot.armUpperFar = -84 + 104 * mantle - 20 * stand;
    p.rot.armLowerFar = -14 - 16 * Math.sin(k * Math.PI);

    // Knees tuck up cleanly to clear the lip, then extend to stand
    p.rot.legUpperNear = -76 * (1 - stand) - 10 * mantle * (1 - stand);
    p.rot.legLowerNear = 90 * (1 - stand);
    p.rot.legUpperFar = -54 * (1 - stand);
    p.rot.legLowerFar = 70 * (1 - stand);

    p.rot.tail = 26 * (1 - stand);
    p.handPoseNear = 'open';
    p.handPoseFar = 'open';
    p.shadowAlpha = 0.45 * stand;
    p.face = stand > 0.5 ? 'neutral' : 'determined';
  },

  block(p, t) {
    // Dedicated front-facing arms-out Blocker guarding both left and right:
    // Cycles firm center stance -> left push -> center -> right push with lively breathing & push pop!
    const cyc = ((t % 64) + 64) % 64;
    let frame = 'blocker/front-0';
    let push = 0;
    if (cyc >= 18 && cyc < 32) {
      frame = 'blocker/front-1';
      push = Math.sin(((cyc - 18) / 14) * Math.PI);
    } else if (cyc >= 50) {
      frame = 'blocker/front-2';
      push = Math.sin(((cyc - 50) / 14) * Math.PI);
    }
    const breath = s(t * 0.14);
    p.frontSprite = frame;
    p.squash = [1 + 0.015 * breath + 0.03 * push, 1 - 0.015 * breath - 0.025 * push];
    p.shadowScale = 1.28 + 0.06 * push;
    p.shadowAlpha = 0.48;
    p.face = 'determined';
  },

  build(p, t) {
    // Choreographed 32-tick cycle synced to sim stepBuild:
    // - phase 0.00..0.50: far hand holds props/plank at stair height; near hand cocks hammer up-back clear of face
    // - phase 0.50: WHACK! hammer strikes cleanly onto the plank as sim places MAT.PLANK in the world
    // - phase 0.76..1.00: purposeful step up onto the freshly laid stair
    const ph = (t % C.BUILD_PERIOD) / C.BUILD_PERIOD;
    const hit = strike(ph, 0.5);
    const stepUp = smoothstep((ph - 0.76) / 0.24);
    const stepArc = Math.sin(stepUp * Math.PI);

    // Kneel slightly while hammering, rise smoothly while stepping onto the plank
    p.off.body = [10 * stepUp, 30 * (1 - stepUp) - 22 * stepArc];
    p.rot.torso = 10 + 8 * hit - 8 * stepUp;
    p.rot.head = 12 + 10 * hit - 10 * stepUp; // watches the plank being nailed

    // Hammer cocks cleanly UP behind the shoulder (never bonking the chin!), then snaps down onto the plank!
    p.rot.armUpperNear = -134 + 74 * hit + 26 * stepUp;
    p.rot.armLowerNear = -26 + 10 * hit;
    p.rot.handNear = -18 + 38 * hit;
    p.hand = { ...HAMMER, rot: 68 + 44 * hit };

    // Far hand holds the wooden plank down at stair level until nailed at ph = 0.50!
    p.rot.armUpperFar = -46 + 14 * stepUp;
    p.rot.armLowerFar = -26 + 8 * hit;
    if (ph < 0.52) {
      const placeK = smoothstep(ph / 0.32);
      const farWorld = -10 + p.rot.armUpperFar + p.rot.armLowerFar;
      p.handFar = {
        ...PLANK,
        rot: -farWorld - 12 * (1 - placeK) - 4,
        scale: 1.55,
      };
    }

    // Planted crouch during nail, then lifting lead leg to step onto the stair
    p.rot.legUpperNear = -26 - 22 * stepArc;
    p.rot.legLowerNear = 36 + 24 * stepArc;
    p.rot.legUpperFar = 16 - 24 * stepUp;
    p.rot.legLowerFar = 22 - 10 * stepUp;

    p.rot.tail = -8 + 12 * hit;
    p.handPoseNear = 'fist';
    p.shadowScale = 1.08 - 0.1 * stepArc;
    p.face = 'determined';
  },

  shrug(p, t) {
    // Expressive cartoon "all out of planks!" double-beat shrug with BOTH upturned open palms clear in silhouette
    const k = smoothstep(t / 5) * (1 - smoothstep((t - (C.SHRUG_TICKS - 4)) / 4));
    const bounce = 1 + 0.14 * Math.sin(t * 0.7);
    p.off.body = [0, 12 * k];
    p.rot.torso = -9 * k;
    p.rot.head = -15 * k + 4 * s(t * 0.5);

    // Near arm flares out-back & up; far arm flares out-front & up — both hands clearly readable!
    p.rot.armUpperNear = 54 * k;
    p.rot.armLowerNear = -58 * k * bounce;
    p.rot.handNear = 28 * k;
    p.rot.armUpperFar = -74 * k;
    p.rot.armLowerFar = -44 * k * bounce;
    p.rot.handFar = 32 * k;
    p.handPoseNear = 'open';
    p.handPoseFar = 'open';

    p.rot.legUpperNear = -14 * k;
    p.rot.legLowerNear = 20 * k;
    p.rot.legUpperFar = 12 * k;
    p.rot.legLowerFar = 14 * k;
    p.rot.tail = 18 * k;
    p.face = 'surprised';
  },

  bash(p, t) {
    // Energetic alternating one-two punches synced to sim BASH_PERIOD (20 ticks):
    // - phase 0.05: explosive near-arm haymaker punch with forward shoulder lunge past the nose!
    // - phase 0.48: quick far-arm follow-up jab
    // - phase 0.68..1.00: purposeful forward steps as sim advances
    const ph = (t % C.BASH_PERIOD) / C.BASH_PERIOD;
    const punchNear = strike(ph, 0.05);
    const punchFar = strike(ph, 0.48);
    const march = clamp01((ph - 0.68) / 0.32);

    // Near arm: cocks back by the ribs, then shoots straight forward with a boxer's shoulder reach!
    p.rot.armUpperNear = 44 - 142 * punchNear;
    p.rot.armLowerNear = -98 + 98 * punchNear;
    p.rot.handNear = -10 + 12 * punchNear;
    p.off.armUpperNear = [72 * punchNear - 18 * (1 - punchNear), -16 * punchNear];

    // Far arm: alternating jab
    p.rot.armUpperFar = 16 - 120 * punchFar;
    p.rot.armLowerFar = -88 + 86 * punchFar;
    p.off.armUpperFar = [36 * punchFar, -8 * punchFar];
    p.handPoseNear = 'fist';
    p.handPoseFar = 'fist';

    // Grounded athletic lunge into the punch (boots stay planted!)
    const lunge = Math.max(punchNear, punchFar * 0.65);
    p.lean = 2 + 4 * lunge;
    p.rot.torso = 2 + 8 * punchNear - 4 * (1 - punchNear);
    p.rot.head = 2 + 3 * punchNear;

    if (march > 0) {
      walkLegs(p, march * 0.5, 0.75);
    } else {
      p.rot.legUpperNear = -24 - 8 * lunge;
      p.rot.legLowerNear = 30 + 8 * lunge;
      p.rot.legUpperFar = 24 + 8 * lunge;
      p.rot.legLowerFar = 16;
      p.off.body = [12 * lunge, 16 * lunge];
    }

    p.squash = [1 + 0.05 * punchNear, 1 - 0.04 * punchNear];
    p.rot.tail = -10 - 16 * lunge;
    p.shadowScale = 1.1;
    p.face = 'determined';
  },

  mine(p, t) {
    // Full-body overhead diagonal pickaxe slash synced to MINE_PERIOD (32 ticks):
    // - wind-up: pickaxe lifted high cleanly behind the beanie (never tucked behind the backpack!)
    // - phase 0.03: heavy diagonal downward-forward strike (carves tunnel!)
    // - phase 0.40..0.66: forward step down the mined slope (matches sim advance at 0.50)
    const ph = (t % C.MINE_PERIOD) / C.MINE_PERIOD;
    const hit = strike(ph, 0.03);
    const step = Math.sin(clamp01((ph - 0.4) / 0.26) * Math.PI);

    // Arch back on wind-up, drive chest forward into the diagonal impact
    p.lean = 3 + 5 * hit;
    p.rot.torso = -8 + 24 * hit;
    p.rot.head = -10 + 26 * hit; // tracks pickaxe from high wind-up down to rock impact

    // Clean overhead arc: high behind beanie at hit=0, slashing diagonally down-forward at hit=1!
    p.rot.armUpperNear = -148 + 114 * hit;
    p.rot.armLowerNear = -26 + 18 * hit;
    p.rot.handNear = -14 + 38 * hit;
    p.hand = { ...PICKAXE, rot: 54 + 62 * hit };
    p.handPoseNear = 'fist';
    p.twoHanded = true;

    // Legs absorb impact, then step cleanly forward/down during phase 0.40..0.66
    p.rot.legUpperNear = -22 - 10 * hit - 20 * step;
    p.rot.legLowerNear = 24 + 18 * hit + 26 * step;
    p.rot.legUpperFar = 20 + 14 * step;
    p.rot.legLowerFar = 14 + 12 * hit;
    p.off.body = [8 * hit, 22 * hit - 18 * step];

    p.squash = [1 + 0.04 * hit, 1 - 0.05 * hit];
    p.rot.tail = 14 - 26 * hit;
    p.shadowScale = 1.12;
    p.face = 'determined';
  },

  dig(p, t) {
    // True vertical shovel-digging thrust (100% distinct from Miner's diagonal pickaxe swing!):
    // Centered sturdy stance over the shaft, driving the explorer's D-handle shovel straight down
    // into the soil right ahead of the boots, synced to DIG_PERIOD * 2 (16 ticks).
    const ph = (t % (C.DIG_PERIOD * 2)) / (C.DIG_PERIOD * 2);
    const hit = strike(ph, 0.06);

    p.lean = 2 + 3 * hit;
    p.rot.torso = 8 + 10 * hit;
    p.rot.head = 18 + 10 * hit; // watching the spade plunge straight down

    // Vertical pump: lifts shovel cleanly ahead of muzzle at hit=0, plunges straight down at hit=1!
    p.rot.armUpperNear = -98 + 72 * hit;
    p.rot.armLowerNear = -22 + 12 * hit;
    p.rot.handNear = -4 + 14 * hit;
    p.off.armUpperNear = [48, -16 * (1 - hit) + 20 * hit];
    const armWorld = 4 + p.rot.armUpperNear + p.rot.armLowerNear + p.rot.handNear + p.rot.torso;
    // Keep the spade blade aimed nearly straight down (slight scoop tilt on lift, vertical plunge on hit)
    p.hand = { ...SHOVEL, rot: -armWorld + 20 - 14 * hit };
    p.handPoseNear = 'fist';
    p.twoHanded = true;

    // Wide sturdy squat pumping down into every shovel plunge, boots planted cleanly on ground
    p.rot.legUpperNear = -26 - 10 * hit;
    p.rot.legLowerNear = 36 + 14 * hit;
    p.rot.legUpperFar = 22 + 8 * hit;
    p.rot.legLowerFar = 26 + 12 * hit;
    p.off.body = [0, 24 + 14 * hit];

    p.squash = [1 + 0.05 * hit, 1 - 0.05 * hit];
    p.rot.tail = -16 - 14 * hit;
    p.shadowScale = 1.18;
    p.face = 'determined';
  },

  ohno(p, t) {
    // Escalating panic with sizzling bomb fuse, knee buckle, and pre-blast swell + glow!
    const k = clamp01(t / C.OH_NO_TICKS);
    const amp = 14 + 34 * k * k;
    const jx = s(t * 2.9) * amp;
    const jy = c(t * 3.7) * amp * 0.4;
    const swell = k > 0.65 ? smoothstep((k - 0.65) / 0.35) : 0;

    p.off.body = [jx, 32 * k + jy];
    p.rot.torso = -6 + 10 * s(t * 1.4);
    p.rot.head = -8 + 10 * s(t * 2.1);

    // Clutches the sizzling bomb tightly out in front of the chest
    p.rot.armUpperNear = -50 + 8 * s(t * 2.3);
    p.rot.armLowerNear = -68 - 8 * s(t * 2.3);
    p.rot.armUpperFar = -56 - 8 * s(t * 2.3);
    p.rot.armLowerFar = -74 + 8 * s(t * 2.3);

    const armWorld = 4 + p.rot.armUpperNear + p.rot.armLowerNear;
    p.hand = {
      ...BOMB,
      rot: -armWorld + 14 * s(t * 1.8),
      scale: 1.12 + 0.2 * swell,
      spark: fuseSpark(t, true),
    };

    // Knees knocking together in terror
    p.rot.legUpperNear = -22 * k;
    p.rot.legLowerNear = 36 * k;
    p.rot.legUpperFar = 14 * k;
    p.rot.legLowerFar = 28 * k;

    p.rot.tail = 34 + 14 * s(t * 2.5);
    p.squash = [1 + 0.24 * swell + 0.04 * s(t * 3.2), 1 + 0.16 * swell - 0.04 * s(t * 3.2)];
    // Warm red-orange glow pulse in the last third before detonation
    if (swell > 0) {
      const flash = 0.5 + 0.5 * s(t * 2.2);
      const gb = Math.round(255 * (1 - 0.52 * swell * flash));
      p.tint = (255 << 16) | (gb << 8) | Math.round(gb * 0.8);
    }
    p.shadowScale = 1.1 + 0.25 * swell;
    p.face = 'scared';
  },

  splat(p, t) {
    // High-velocity impact pancake -> elastic jelly rebound -> dazed wobble -> fade out
    const hit = clamp01(t / 2.4);
    const bounce = t > 2.4 ? Math.exp(-(t - 2.4) * 0.24) * Math.sin((t - 2.4) * 1.05) : 0;
    const daze = t > 10 ? 0.04 * Math.sin(t * 0.65) : 0;
    const sx = 1 + 0.52 * hit + 0.18 * bounce + daze;
    const sy = 1 - 0.68 * hit - 0.14 * bounce - daze;

    p.squash = [sx, Math.max(0.24, sy)];
    p.rot.torso = 18 * hit;
    p.rot.head = 22 * hit + 8 * bounce;
    p.rot.armUpperNear = -78 * hit;
    p.rot.armLowerNear = -18 * hit;
    p.rot.armUpperFar = 74 * hit;
    p.rot.armLowerFar = -16 * hit;
    p.rot.legUpperNear = -54 * hit;
    p.rot.legLowerNear = 18 * hit;
    p.rot.legUpperFar = 58 * hit;
    p.rot.legLowerFar = 14 * hit;
    p.rot.tail = -24 * hit;
    p.alpha = 1 - clamp01((t - 22) / 18);
    p.shadowScale = 1.65 * hit + (1 - hit);
    p.shadowAlpha = 0.5 * p.alpha;
    p.face = 'pain';
  },

  drown(p, t) {
    // Bobbing panic struggle (sinks in waves rather than a stiff elevator), arms high & clear of face!
    const w = s(t * 0.55);
    const sink = t * 34 - 110 * Math.abs(s(t * 0.22)) * clamp01(1 - t / 32);
    p.off.body = [12 * s(t * 0.4), Math.max(0, sink)];
    p.rot.torso = -6 + 8 * s(t * 0.35);
    p.rot.head = -18 + 6 * w; // gasping upward for air!
    // Thrashing arms high overhead, clear of both face and backpack
    p.rot.armUpperNear = 168 + 16 * w;
    p.rot.armLowerNear = -10 - 10 * w;
    p.rot.armUpperFar = -148 - 18 * w;
    p.rot.armLowerFar = -16 + 10 * w;
    p.rot.legUpperNear = -26 + 22 * w;
    p.rot.legLowerNear = 48;
    p.rot.legUpperFar = -16 - 22 * w;
    p.rot.legLowerFar = 44;
    p.alpha = 1 - clamp01((t - 18) / 22);
    p.shadowAlpha = 0;
    p.face = 'scared';
  },

  burn(p, t) {
    // Frantic high-knee panic sprint under flames, arms flailing high & clear of face, scorching with ember flicker!
    const w = s(t * 1.15);
    walkLegs(p, (t / 7) % 1, 1.05);
    p.rot.torso = -6 + 10 * s(t * 0.8);
    p.rot.head = -12 + 8 * c(t * 0.9);
    // Arms thrown high overhead clear of eyes and backpack
    p.rot.armUpperNear = 166 + 18 * w;
    p.rot.armLowerNear = -12;
    p.rot.armUpperFar = -146 - 20 * w;
    p.rot.armLowerFar = -16;
    // Soot darkening with warm orange firelight flicker
    const k = clamp01(t / 24);
    const flicker = 0.5 + 0.5 * s(t * 2.4);
    const r = Math.round(255 - 160 * k + 45 * (1 - k) * flicker);
    const g = Math.round(255 - 200 * k + 18 * (1 - k) * flicker);
    const b = Math.round(255 - 215 * k);
    p.tint = (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.max(0, b);
    p.alpha = 1 - clamp01((t - 24) / 16);
    p.shadowAlpha = 0.4 * p.alpha;
    p.face = 'pain';
  },

  exiting(p, t) {
    // Joyful victory hop & cheer, spiraling gently into the glowing blue portal!
    const k = clamp01(t / C.EXIT_TICKS);
    const hop = Math.sin(clamp01(k / 0.55) * Math.PI);
    const shrink = smoothstep((k - 0.2) / 0.8);

    p.off.body = [0, -240 * hop - 140 * shrink];
    p.lean = -12 * hop + 24 * shrink;
    p.rot.torso = -12 * hop;
    p.rot.head = -14;
    // Arms flung up in triumph, clear of the happy face
    p.rot.armUpperNear = 152 - 10 * hop;
    p.rot.armLowerNear = -26;
    p.rot.armUpperFar = -148 + 10 * hop;
    p.rot.armLowerFar = -22;
    // Celebratory tucked jump knees
    p.rot.legUpperNear = -36 * hop;
    p.rot.legLowerNear = 68 * hop;
    p.rot.legUpperFar = -22 * hop;
    p.rot.legLowerFar = 58 * hop;
    p.rot.tail = 30 * hop;

    const sc = 1 - 0.85 * shrink;
    p.squash = [sc * (1 - 0.1 * hop), sc * (1 + 0.14 * hop)];
    p.alpha = 1 - shrink * shrink;
    // Cool cyan-white portal wash as the critter enters the vortex
    const rg = Math.round(255 - 70 * shrink);
    p.tint = (rg << 16) | (Math.min(255, rg + 45) << 8) | 255;
    p.shadowAlpha = 0.4 * (1 - hop) * p.alpha;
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
  walk: 0.65,
  bash: 0.65,
  burn: 0.55,
  block: 1,
  build: 0.9,
  shrug: 1,
  mine: 0.95,
  dig: 1,
  ohno: 1,
  exiting: 0,
};

/** State transition crossfade duration (in sim ticks) when entering each state. */
const BLEND_IN_TICKS: Partial<Record<CritterState, number>> = {
  walk: 5,
  fall: 4,
  float: 5,
  climb: 5,
  hoist: 3,
  block: 5,
  build: 5,
  shrug: 4,
  bash: 4,
  mine: 4,
  dig: 4,
  ohno: 3,
  splat: 0,
  drown: 2,
  burn: 2,
  exiting: 3,
};

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

/**
 * Poses `rig` for the given critter state. `dir` flips it to face left;
 * `scale` is screen units per sim px (1 when drawn inside the level layer).
 */
export function poseCritter(rig: CritterRig, input: PoseInput, dir: 1 | -1, scale = 1): void {
  rig.syncDetail();
  const p = base();
  ANIMS[input.state]?.(p, input.t, input);

  // Bomber countdown: crisp un-mirrored digit (5..1) above the beanie, pulsing each second!
  if (input.fuse > 0 && input.state !== 'ohno') {
    const secsLeft = Math.ceil(input.fuse / C.TICK_RATE);
    const frac = (input.fuse % C.TICK_RATE) / C.TICK_RATE; // 1 just after tick down -> 0
    const beat = frac > 0.7 ? smoothstep((frac - 0.7) / 0.3) : 0;
    rig.setCountdown(secsLeft, dir, beat, secsLeft <= 2);
  } else {
    rig.setCountdown(null, dir);
  }

  // Idle life: natural blinks every few seconds; tail never fully still.
  const time = input.t + input.seed * 37;
  if (p.face !== 'happy' && p.face !== 'pain') {
    const cyc = time % 150;
    if (cyc < 4) p.eyes = 0.1;
  }
  // Propagate base tail motion along the skinned tail chain with phase lag
  const tw = time * 0.07;
  const tail = p.rot.tail ?? 0;
  p.rot.tail = tail + 5 * s(tw);
  p.rot.tailMid = (p.rot.tailMid ?? 0) + 0.55 * tail + 7 * s(tw - 0.9);
  p.rot.tailTip = (p.rot.tailTip ?? 0) + 0.45 * tail + 9 * s(tw - 1.8);

  // Feet: undo the leg's rotation (and lean) so soles stay grounded.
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

  // Smooth crossfade on live state transitions (never alters frozen/first-frame screenshots).
  const bl = rig.blend;
  if (bl.lastState !== null && bl.lastState !== input.state) {
    const dur = BLEND_IN_TICKS[input.state] ?? 4;
    if (dur > 0 && input.t < dur) {
      bl.blendFrom = {
        rot: { ...bl.cur.rot },
        offX: { ...bl.cur.offX },
        offY: { ...bl.cur.offY },
        lean: bl.cur.lean,
        squashX: bl.cur.squashX,
        squashY: bl.cur.squashY,
      };
      bl.blendDuration = dur;
      bl.blendStartT = input.t;
    } else {
      bl.blendFrom = null;
    }
  } else if (input.t < bl.lastT) {
    // Time jumped backward (preview loop reset): clear blend cleanly
    bl.blendFrom = null;
  }
  bl.lastState = input.state;
  bl.lastT = input.t;

  let blendK = 1;
  if (bl.blendFrom) {
    const raw = (input.t - bl.blendStartT) / bl.blendDuration;
    if (raw >= 1 || raw < 0) {
      bl.blendFrom = null;
    } else {
      blendK = smoothstep(raw);
    }
  }

  // Compute blended bone targets and record them for future transitions.
  const from = bl.blendFrom;
  const finalRot: Partial<Record<BoneName, number>> = {};
  const finalOffX: Partial<Record<BoneName, number>> = {};
  const finalOffY: Partial<Record<BoneName, number>> = {};
  for (const name of ALL_BONES) {
    const tr = p.rot[name] ?? 0;
    const ox = p.off[name]?.[0] ?? 0;
    const oy = p.off[name]?.[1] ?? 0;
    const r = from ? lerp(from.rot[name] ?? 0, tr, blendK) : tr;
    const x = from ? lerp(from.offX[name] ?? 0, ox, blendK) : ox;
    const y = from ? lerp(from.offY[name] ?? 0, oy, blendK) : oy;
    finalRot[name] = r;
    finalOffX[name] = x;
    finalOffY[name] = y;
    bl.cur.rot[name] = r;
    bl.cur.offX[name] = x;
    bl.cur.offY[name] = y;
  }
  const lean = from ? lerp(from.lean, p.lean, blendK) : p.lean;
  const squashX = from ? lerp(from.squashX, p.squash[0], blendK) : p.squash[0];
  const squashY = from ? lerp(from.squashY, p.squash[1], blendK) : p.squash[1];
  bl.cur.lean = lean;
  bl.cur.squashX = squashX;
  bl.cur.squashY = squashY;

  // Apply bones; keep arms rigidly coupled to the torso's shoulder sockets as the spine bends!
  const torsoBone = rig.bone('torso');
  const torsoRad = ((finalRot.torso ?? 0) * Math.PI) / 180;
  const cosT = Math.cos(torsoRad);
  const sinT = Math.sin(torsoRad);
  const torsoOX = finalOffX.torso ?? 0;
  const torsoOY = finalOffY.torso ?? 0;

  for (const name of ALL_BONES) {
    const b = rig.bone(name);
    let rotRad = b.restRot + (((finalRot[name] ?? 0) + (ARM_BEND[name] ?? 0)) * Math.PI) / 180;
    let px = b.restX + (finalOffX[name] ?? 0);
    let py = b.restY + (finalOffY[name] ?? 0);
    if (name === 'armUpperNear' || name === 'armUpperFar') {
      // Arms are siblings of torso under pelvis for clean layering; follow torso rotation/offset exactly.
      const rx = b.restX - torsoBone.restX;
      const ry = b.restY - torsoBone.restY;
      px = torsoBone.restX + rx * cosT - ry * sinT + torsoOX + (finalOffX[name] ?? 0);
      py = torsoBone.restY + rx * sinT + ry * cosT + torsoOY + (finalOffY[name] ?? 0);
      rotRad += torsoRad;
    }
    b.node.rotation = rotRad;
    b.node.position.set(px, py);
  }

  rig.bone('armUpperFar').node.visible = !p.twoHanded;
  // Permanent skill overlays on the torso: rope/chalk bag for Climbers, strapped umbrella for Floaters (hidden once deployed).
  rig.bone('climberGear').node.visible = Boolean(input.climber);
  rig.bone('floaterGear').node.visible = Boolean(input.floater) && input.state !== 'float';
  rig.updateSkins();

  rig.setFrontSprite(p.frontSprite, dir);
  const k = (scale * C.BODY_H) / RIG_HEIGHT;
  rig.root.scale.set(k * dir * squashX, k * squashY);
  rig.root.rotation = ((lean * dir) * Math.PI) / 180;
  rig.root.alpha = p.alpha;
  rig.root.tint = p.tint;
  rig.setShadow(p.shadowAlpha, p.shadowScale, p.shadowY);

  // Side view expressions: swappable eye + side-profile mouth!
  rig.setFrame('eyeNear', `face/${p.face}-eye`);
  rig.setFrame('mouth', `face/${p.face}-mouth`);
  const eye = rig.bone('eyeNear');
  eye.node.scale.set(eye.restSX, eye.restSY * p.eyes);

  // Swappable gloved hand variants (relaxed / clenched fist / open halt palm).
  const handFrame = (side: 'near' | 'far', mode: HandPose) =>
    mode === 'relax' ? `parts/hand-${side}` : `parts/hand-${mode}-${side}`;
  rig.setFrame('handNear', handFrame('near', p.handPoseNear));
  rig.setFrame('handFar', handFrame('far', p.handPoseFar));

  const prop = (at: BoneName, pr: Prop | null, unbend = 0) =>
    rig.setProp(
      at,
      pr?.frame ?? null,
      pr?.grip,
      (pr?.rot ?? 0) - unbend,
      pr?.scale ?? 1,
      pr?.front ?? false,
      pr?.scaleX ?? 1,
      pr?.scaleY ?? 1,
      pr?.spark ?? null,
    );
  prop('gripNear', p.hand, ARM_BEND.armLowerNear);
  prop('gripFar', p.handFar, ARM_BEND.armLowerFar);
  prop('chest', p.chest);
  prop('overhead', p.overhead);
}
