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
      name: 'armUpperFar',
      frame: 'parts/arm-upper-far',
      pivot: [78, 32],
      at: [262, 118],
      children: ['self', { name: 'armLowerFar', frame: 'parts/arm-lower-far', pivot: [52, 34], at: [80, 192], children: ['self', { name: 'handFar', at: [168, 248] }] }],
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
      frame: 'parts/arm-upper-near',
      pivot: [80, 34],
      at: [96, 128],
      children: ['self', { name: 'armLowerNear', frame: 'parts/arm-lower-near', pivot: [56, 36], at: [82, 196], children: ['self', { name: 'handNear', at: [150, 252] }] }],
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

let sheet: Spritesheet | null = null;

export async function loadCritterAtlas(): Promise<Spritesheet> {
  if (!sheet) {
    sheet = await Assets.load<Spritesheet>({
      src: `${import.meta.env.BASE_URL}assets/critter/critter.json`,
      data: { textureOptions: { autoGenerateMipmaps: true, scaleMode: 'linear', mipmapFilter: 'linear' } },
    });
  }
  return sheet;
}

export function critterTexture(frame: string): Texture {
  if (!sheet) throw new Error('critter atlas not loaded');
  const t = sheet.textures[frame];
  if (!t) throw new Error(`critter atlas has no frame "${frame}"`);
  return t;
}

/**
 * Art-px size of a frame. The atlas is packed at a fraction of the original
 * art, but its `meta.scale` makes Pixi report textures in art px already.
 */
function artSize(t: Texture): [number, number] {
  return [t.width, t.height];
}

/** One puppet instance. Bones are plain containers; animation sets their rotation/offsets each frame. */
export class CritterRig {
  /** Feet at (0, 0), sized so the rig is BODY_H sim px tall. */
  readonly root = new Container();
  readonly bones = new Map<BoneName, Bone>();
  /** Props currently attached, by attachment bone. */
  private readonly props = new Map<string, Sprite>();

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
      const tex = critterTexture(def.frame);
      const [w, h] = artSize(tex);
      pivot = def.pivot ?? [w / 2, h / 2];
      sprite = new Sprite(tex);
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

  setFrame(name: BoneName, frame: string): void {
    const b = this.bone(name);
    if (b.sprite) {
      const tex = critterTexture(frame);
      if (b.sprite.texture !== tex) b.sprite.texture = tex;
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
    const tex = critterTexture(frame);
    if (!s) {
      s = new Sprite(tex);
      this.props.set(at, s);
      this.bone(at).node.addChild(s);
    }
    s.visible = true;
    if (s.texture !== tex) s.texture = tex;
    const [w, h] = artSize(tex);
    const [gx, gy] = grip ?? [w / 2, h / 2];
    s.anchor.set(gx / w, gy / h);
    s.scale.set(scale);
    s.rotation = (rotationDeg * Math.PI) / 180;
    return s;
  }
}
