import { Assets, Container, Sprite, type Spritesheet, type Texture } from 'pixi.js';
import { BODY_H } from '../sim/constants';

/** Feet to beanie top in art px, at rest. */
export const RIG_HEIGHT = 1190;

export type BoneName =
  | 'body'
  | 'torso'
  | 'tail'
  | 'head'
  | 'earNear'
  | 'earFar'
  | 'beanie'
  | 'eyeNear'
  | 'eyeFar'
  | 'mouth'
  | 'nose'
  | 'armUpperNear'
  | 'armLowerNear'
  | 'armUpperFar'
  | 'armLowerFar'
  | 'legUpperNear'
  | 'legLowerNear'
  | 'legUpperFar'
  | 'legLowerFar'
  | 'handNear'
  | 'handFar'
  | 'chest'
  | 'overhead';

interface BoneDef {
  name: BoneName;
  /** Atlas frame drawn by this bone, if any. */
  frame?: string;
  /** Joint in this bone's own frame (art px from the frame's top-left). Default: centre. */
  pivot?: [number, number];
  /** Where the joint sits in the parent's frame (art px from the parent frame's top-left). */
  at: [number, number];
  scale?: [number, number];
  /** Children, back to front. A child listed before `'self'` draws behind this bone's sprite. */
  children?: (BoneDef | 'self')[];
}

/**
 * The critter as a tree of bones, back to front. Coordinates were measured on
 * the delivered parts sheet. The body's joint is the hip centre; the root
 * puts the feet at (0, 0).
 */
const SKELETON: BoneDef = {
  name: 'body',
  // The body has no sprite of its own; it uses the torso's frame, so limbs are placed in torso px.
  pivot: [176, 370],
  at: [0, -328],
  children: [
    {
      // The "arm-lower" pieces are whole arms (shoulder to paw, elbow drawn in), so each arm is one
      // rigid sprite; the upper-arm pieces are unused. armUpper* is a bare shoulder joint, so poses
      // can still split a swing between shoulder and "elbow" rotation (they simply add up).
      name: 'armUpperFar',
      at: [262, 112],
      children: [{ name: 'armLowerFar', frame: 'parts/arm-lower-far', pivot: [52, 45], at: [0, 0], children: ['self', { name: 'handFar', at: [176, 250] }] }],
    },
    {
      name: 'legUpperFar',
      frame: 'parts/leg-upper-far',
      pivot: [96, 46],
      at: [238, 360],
      children: ['self', { name: 'legLowerFar', frame: 'parts/leg-lower-far', pivot: [80, 40], at: [96, 178] }],
    },
    { name: 'tail', frame: 'parts/tail', pivot: [16, 70], at: [44, 372], scale: [-1, 1] },
    {
      name: 'torso',
      frame: 'parts/torso',
      pivot: [176, 370],
      at: [176, 370],
      children: ['self', { name: 'chest', at: [250, 250] }],
    },
    {
      name: 'legUpperNear',
      frame: 'parts/leg-upper-near',
      pivot: [92, 46],
      at: [126, 368],
      children: ['self', { name: 'legLowerNear', frame: 'parts/leg-lower-near', pivot: [76, 40], at: [90, 182] }],
    },
    {
      name: 'head',
      frame: 'parts/head',
      pivot: [196, 396],
      at: [172, 46],
      children: [
        { name: 'earFar', frame: 'parts/ear-far', pivot: [46, 128], at: [318, 130] },
        'self',
        { name: 'eyeFar', frame: 'face/neutral-eye', at: [334, 212], scale: [0.62, 0.8] },
        { name: 'eyeNear', frame: 'face/neutral-eye', at: [224, 214], scale: [0.78, 0.86] },
        { name: 'nose', frame: 'face/nose', at: [300, 286], scale: [0.85, 0.85] },
        { name: 'mouth', frame: 'face/neutral-mouth', at: [294, 334], scale: [0.62, 0.62] },
        { name: 'earNear', frame: 'parts/ear-near', pivot: [104, 140], at: [92, 168] },
        { name: 'beanie', frame: 'parts/beanie', pivot: [206, 300], at: [200, 176] },
        { name: 'overhead', at: [200, -150] },
      ],
    },
    {
      name: 'armUpperNear',
      at: [82, 112],
      children: [{ name: 'armLowerNear', frame: 'parts/arm-lower-near', pivot: [66, 45], at: [0, 0], children: ['self', { name: 'handNear', at: [152, 252] }] }],
    },
  ],
};

export interface Bone {
  readonly name: BoneName;
  readonly node: Container;
  readonly sprite: Sprite | null;
  readonly restX: number;
  readonly restY: number;
  readonly restSX: number;
  readonly restSY: number;
}

/** Atlas detail levels (fraction of the original art), largest first; see tools/process_art.py. */
const LEVEL_SCALES = [0.35, 0.2, 0.11, 0.06, 0.035];
/** Ratio between neighbouring levels: the most the GPU ever shrinks a level. */
const MAX_MINIFY = 1.8;

interface ArtFrame {
  art: { w: number; h: number };
}

let sheets: Spritesheet[] = [];
let level = 0;
/** Bumped when the level changes, so rigs know to swap textures. */
let levelVersion = 0;
let loading: Promise<void> | null = null;

/** Loads every detail level of the critter atlas (they are small; all together < 1 MB). */
export function loadCritterAtlas(): Promise<void> {
  loading ??= Promise.all(
    LEVEL_SCALES.map((_, i) =>
      Assets.load<Spritesheet>({
        src: `${import.meta.env.BASE_URL}assets/critter/critter-${i}.json`,
        // Each level is already downscaled with Lanczos; no mipmaps, so it stays crisp.
        data: { textureOptions: { autoGenerateMipmaps: false, scaleMode: 'linear' } },
      }),
    ),
  ).then((s) => {
    sheets = s;
  });
  return loading;
}

/**
 * Picks the atlas level for critters drawn at `devicePxPerArtPx` (device px
 * per original-art px): the smallest level that is still at least that
 * detailed, so the GPU only ever shrinks textures (by up to ~1.8x), never
 * enlarges them.
 */
export function setCritterDetail(devicePxPerArtPx: number): void {
  const need = devicePxPerArtPx;
  const cur = LEVEL_SCALES[level];
  // Hysteresis: keep the current level while it is still fine, so zooming near a threshold doesn't flicker.
  if (cur >= need && cur <= need * MAX_MINIFY * 1.15) return;
  let best = 0;
  for (let i = 0; i < LEVEL_SCALES.length; i++) if (LEVEL_SCALES[i] >= need) best = i;
  if (best !== level) {
    level = best;
    levelVersion++;
  }
}

export function critterTexture(frame: string): Texture {
  const sheet = sheets[level];
  if (!sheet) throw new Error('critter atlas not loaded');
  const t = sheet.textures[frame];
  if (!t) throw new Error(`critter atlas has no frame "${frame}"`);
  return t;
}

/** Original-art size of a frame; the rig works in art px whatever the atlas level. */
function artSize(frame: string): [number, number] {
  const f = (sheets[level].data.frames as Record<string, unknown>)[frame] as ArtFrame;
  return [f.art.w, f.art.h];
}

/** Points `sprite` at `frame` in the current level, scaled so its texture covers the frame's art size. */
function applyFrame(sprite: Sprite, frame: string, scale = 1): [number, number] {
  const tex = critterTexture(frame);
  if (sprite.texture !== tex) sprite.texture = tex;
  const [w, h] = artSize(frame);
  sprite.scale.set((scale * w) / tex.width, (scale * h) / tex.height);
  return [w, h];
}

/** One puppet instance. Bones are plain containers; animation sets their rotation/offsets each frame. */
export class CritterRig {
  /** Feet at (0, 0), sized so the rig is BODY_H sim px tall. */
  readonly root = new Container();
  readonly bones = new Map<BoneName, Bone>();
  /** Props currently attached, by attachment bone. */
  private readonly props = new Map<string, Sprite>();
  /** Frame and extra scale shown by each sprite, so textures can be swapped when the atlas level changes. */
  private readonly frames = new Map<Sprite, string>();
  private readonly propScale = new Map<Sprite, number>();
  private version = levelVersion;

  constructor() {
    this.root.scale.set(BODY_H / RIG_HEIGHT);
    this.build(SKELETON, this.root, [0, 0]);
  }

  bone(name: BoneName): Bone {
    return this.bones.get(name)!;
  }

  private build(def: BoneDef, parent: Container, parentPivot: [number, number]): void {
    const node = new Container();
    let sprite: Sprite | null = null;
    let pivot: [number, number] = def.pivot ?? [0, 0];
    if (def.frame) {
      sprite = new Sprite();
      const [w, h] = applyFrame(sprite, def.frame);
      this.frames.set(sprite, def.frame);
      pivot = def.pivot ?? [w / 2, h / 2];
      sprite.anchor.set(pivot[0] / w, pivot[1] / h);
    }
    // `at` is measured from the parent frame's top-left; the parent's origin is its pivot.
    const restX = def.at[0] - parentPivot[0];
    const restY = def.at[1] - parentPivot[1];
    const [sx, sy] = def.scale ?? [1, 1];
    node.position.set(restX, restY);
    node.scale.set(sx, sy);
    parent.addChild(node);
    this.bones.set(def.name, { name: def.name, node, sprite, restX, restY, restSX: sx, restSY: sy });
    const kids = def.children ?? ['self'];
    if (!kids.includes('self')) kids.unshift('self');
    for (const k of kids) {
      if (k === 'self') {
        if (sprite) node.addChild(sprite);
      } else {
        this.build(k, node, pivot);
      }
    }
  }

  /** Swaps every texture to the current atlas level if it changed since the last call. */
  syncDetail(): void {
    if (this.version === levelVersion) return;
    this.version = levelVersion;
    for (const [sprite, frame] of this.frames) applyFrame(sprite, frame, this.propScale.get(sprite) ?? 1);
  }

  setFrame(name: BoneName, frame: string): void {
    const b = this.bone(name);
    if (b.sprite && this.frames.get(b.sprite) !== frame) {
      applyFrame(b.sprite, frame);
      this.frames.set(b.sprite, frame);
    }
  }

  /**
   * Shows `frame` attached at bone `at` (or hides it with null). `grip` is the
   * point of the prop held at the bone, in art px of the prop.
   */
  setProp(at: BoneName, frame: string | null, grip?: [number, number], rotationDeg = 0, scale = 1): Sprite | null {
    let s = this.props.get(at);
    if (!frame) {
      if (s) s.visible = false;
      return null;
    }
    if (!s) {
      s = new Sprite();
      this.props.set(at, s);
      const node = this.bone(at).node;
      if (at === 'handNear' || at === 'handFar') {
        // Behind the arm, so the paw closes over the handle. Hand joints never move off their rest spot.
        s.position.copyFrom(node.position);
        node.parent!.addChildAt(s, 0);
      } else {
        node.addChild(s);
      }
    }
    s.visible = true;
    const [w, h] = applyFrame(s, frame, scale);
    this.frames.set(s, frame);
    this.propScale.set(s, scale);
    const [gx, gy] = grip ?? [w / 2, h / 2];
    s.anchor.set(gx / w, gy / h);
    s.rotation = (rotationDeg * Math.PI) / 180;
    return s;
  }
}
