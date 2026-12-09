import { Assets, Container, Sprite, type Spritesheet, type Texture } from 'pixi.js';
import { BODY_H } from '../sim/constants';

/** Feet to beanie top in art px, at rest. */
export const RIG_HEIGHT = 1890;

export type BoneName =
  | 'body'
  | 'torso'
  | 'tail'
  | 'head'
  | 'earNear'
  | 'earFar'
  | 'beanie'
  | 'goggles'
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
  /**
   * The joint on this bone's own piece, in source-sheet px (where the piece sits on the parts sheet).
   * Default: the frame's centre; for a bone without a frame, the point given by `at`.
   */
  joint?: [number, number];
  /**
   * Where the joint attaches to the parent, in the parent's sheet px (a point on the parent's piece).
   * For the root bone: the offset from the feet.
   */
  at: [number, number];
  scale?: [number, number];
  /** Children, back to front. A child listed before `'self'` draws behind this bone's sprite. */
  children?: (BoneDef | 'self')[];
}

/**
 * The side-profile critter (parts sheet R4) as a tree of bones, back to front.
 * Every point is measured on the delivered sheet, so a piece's joint and the
 * spot it attaches to on its parent can be read straight off the image.
 * The body's joint is the near hip; the root puts the feet at (0, 0).
 */
const SKELETON: BoneDef = {
  name: 'body',
  joint: [836, 1268],
  at: [0, -621],
  children: [
    {
      name: 'armUpperFar',
      frame: 'parts/arm-upper-far',
      joint: [1612, 748],
      at: [880, 792],
      children: [
        {
          name: 'armLowerFar',
          frame: 'parts/arm-lower-far',
          joint: [1688, 1018],
          at: [1604, 968],
          children: ['self', { name: 'handFar', at: [1848, 1228] }],
        },
        'self',
      ],
    },
    {
      name: 'legUpperFar',
      frame: 'parts/leg-upper-far',
      joint: [1165, 1262],
      at: [868, 1258],
      scale: [1.1, 1.1],
      children: [{ name: 'legLowerFar', frame: 'parts/leg-lower-far', joint: [1188, 1540], at: [1196, 1478] }, 'self'],
    },
    { name: 'tail', frame: 'parts/tail', joint: [640, 1300], at: [775, 1190], scale: [0.88, 0.88] },
    {
      name: 'torso',
      frame: 'parts/torso',
      joint: [836, 1268],
      at: [836, 1268],
      children: ['self', { name: 'chest', at: [1060, 930] }],
    },
    {
      name: 'legUpperNear',
      frame: 'parts/leg-upper-near',
      joint: [834, 1270],
      at: [836, 1268],
      children: [{ name: 'legLowerNear', frame: 'parts/leg-lower-near', joint: [750, 1562], at: [832, 1522] }, 'self'],
    },
    {
      name: 'head',
      frame: 'parts/head',
      joint: [330, 600],
      at: [1005, 668],
      children: [
        { name: 'earNear', at: [140, 240] },
        { name: 'earFar', at: [140, 240] },
        'self',
        { name: 'nose', at: [510, 390] },
        { name: 'mouth', at: [440, 470] },
        { name: 'eyeFar', at: [440, 318] },
        { name: 'eyeNear', frame: 'face/neutral-eye', at: [438, 318], scale: [0.72, 0.9] },
        {
          name: 'beanie',
          frame: 'parts/beanie',
          joint: [960, 400],
          at: [322, 214],
          children: ['self', { name: 'goggles', frame: 'parts/goggles', joint: [1620, 335], at: [1150, 330], scale: [0.5, 0.5] }],
        },
        { name: 'overhead', at: [330, -120] },
      ],
    },
    {
      name: 'armUpperNear',
      frame: 'parts/arm-upper-near',
      joint: [1366, 756],
      at: [850, 800],
      children: [
        {
          name: 'armLowerNear',
          frame: 'parts/arm-lower-near',
          joint: [1338, 1048],
          at: [1346, 980],
          children: ['self', { name: 'handNear', at: [1528, 1246] }],
        },
        'self',
      ],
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
  art: { w: number; h: number; sheetX: number; sheetY: number };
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
function artInfo(frame: string): ArtFrame['art'] {
  const f = (sheets[level].data.frames as Record<string, unknown>)[frame] as ArtFrame | undefined;
  if (!f) throw new Error(`critter atlas has no frame "${frame}"`);
  return f.art;
}

function artSize(frame: string): [number, number] {
  const a = artInfo(frame);
  return [a.w, a.h];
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

  /** `parentJoint` is the parent's joint in the parent's sheet px; children's `at` are in the same space. */
  private build(def: BoneDef, parent: Container, parentJoint: [number, number]): void {
    const node = new Container();
    let sprite: Sprite | null = null;
    let joint: [number, number] = def.joint ?? def.at;
    if (def.frame) {
      sprite = new Sprite();
      const [w, h] = applyFrame(sprite, def.frame);
      this.frames.set(sprite, def.frame);
      const a = artInfo(def.frame);
      joint = def.joint ?? [a.sheetX + w / 2, a.sheetY + h / 2];
      sprite.anchor.set((joint[0] - a.sheetX) / w, (joint[1] - a.sheetY) / h);
    }
    const restX = def.at[0] - parentJoint[0];
    const restY = def.at[1] - parentJoint[1];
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
        this.build(k, node, joint);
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
  setProp(at: BoneName, frame: string | null, grip?: [number, number], rotationDeg = 0, scale = 1, front = false): Sprite | null {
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
    if (at === 'handNear' || at === 'handFar') {
      // Handles go behind the paw (the fist closes over them); things held in the palm go in front.
      const parent = s.parent!;
      const want = front ? parent.children.length - 1 : 0;
      if (parent.getChildIndex(s) !== want) parent.setChildIndex(s, want);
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
