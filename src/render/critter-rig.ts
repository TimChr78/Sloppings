import { Assets, Container, Mesh, MeshGeometry, Sprite, type Spritesheet, type Texture } from 'pixi.js';
import { BODY_H } from '../sim/constants';

/** Feet to beanie top in art px, at rest. */
export const RIG_HEIGHT = 1890;

export type BoneName =
  | 'body'
  | 'pelvis'
  | 'torso'
  | 'chest'
  | 'neck'
  | 'tail'
  | 'tailMid'
  | 'tailTip'
  | 'head'
  | 'earFar'
  | 'face'
  | 'beanie'
  | 'beanieCrown'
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
  | 'gripNear'
  | 'gripFar'
  | 'footNear'
  | 'footFar'
  | 'gogglesStrap'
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
   * A bone without a frame has no piece of its own: its children use its parent's sheet px.
   * For the root bone: the offset from the feet.
   */
  at: [number, number];
  scale?: [number, number];
  /** Rest rotation in degrees (clockwise); poses add to it. */
  rot?: number;
  /** Draw the frame as a mesh bent by a chain of child bones instead of a rigid sprite. */
  skin?: SkinDef;
  /** Children, back to front. A child listed before `'self'` draws behind this bone's sprite. */
  children?: (BoneDef | 'self')[];
}

interface SkinDef {
  /** Bones of the chain after this one (each a descendant of the previous), base to tip. */
  chain: BoneName[];
  /** The piece's centre line, base to tip, in sheet px: vertices follow the bone of the part they sit nearest. */
  centre: [number, number][];
  /** Grid of vertices over the piece (columns, rows). */
  grid: [number, number];
  /** Half-width of the blend between neighbouring bones, in px along the centre line. */
  blend: number;
}

/**
 * The side-profile critter (parts sheet R4) as a tree of bones, back to front.
 * Every point is measured on the delivered sheet, so a piece's joint and the
 * spot it attaches to on its parent can be read straight off the image.
 *
 * root (on the ground, between the feet)
 *   pelvis (groin) - far arm, far leg, tail chain, torso, near leg, near arm
 *     torso - chest, neck - head pivot (base of the skull)
 *       head - rear ear (behind), face (eyes, nose, mouth), beanie cuff - crown (behind), goggles
 *
 * The far shoulder and hip sit forward of the near ones (the body is turned a little towards
 * the viewer), so the limbs on the two sides never stack. Elbows and knees pivot on the seam
 * where the upper piece overlaps the lower one; hips and shoulders at the centre of the
 * piece's rounded top, so it turns in place inside its socket instead of pulling out of it.
 */
const SKELETON: BoneDef = {
  name: 'body',
  joint: [971, 1903],
  at: [0, 0],
  children: [
    {
      name: 'pelvis',
      at: [960, 1170],
      children: [
        {
          name: 'armUpperFar',
          frame: 'parts/arm-upper-far',
          joint: [1590, 772],
          at: [1100, 792],
          rot: -10,
          children: [
            {
              name: 'armLowerFar',
              frame: 'parts/arm-lower-far',
              joint: [1680, 1025],
              at: [1596, 975],
              rot: -24,
              children: [
                'self',
                { name: 'handFar', frame: 'parts/hand-far', joint: [1772, 1118], at: [1772, 1118], children: ['self', { name: 'gripFar', at: [1848, 1228] }] },
              ],
            },
            'self',
          ],
        },
        {
          name: 'legUpperFar',
          frame: 'parts/leg-upper-far',
          joint: [1165, 1265],
          at: [967, 1250],
          scale: [1.18, 1.18],
          rot: -7,
          children: [
            {
              name: 'legLowerFar',
              frame: 'parts/leg-lower-far',
              joint: [1192, 1557],
              at: [1200, 1522],
              rot: 3,
              children: ['self', { name: 'footFar', frame: 'parts/foot-far', joint: [1175, 1690], at: [1175, 1690] }],
            },
            'self',
          ],
        },
        {
          name: 'tail',
          frame: 'parts/tail',
          joint: [640, 1336],
          at: [792, 1178],
          scale: [0.88, 0.88],
          skin: {
            chain: ['tailMid', 'tailTip'],
            centre: [[640, 1335], [560, 1370], [475, 1398], [360, 1420], [260, 1410], [195, 1345], [185, 1245], [240, 1130], [262, 1085]],
            grid: [10, 9],
            blend: 45,
          },
          children: ['self', { name: 'tailMid', at: [398, 1413], children: [{ name: 'tailTip', at: [193, 1321] }] }],
        },
        {
          name: 'torso',
          frame: 'parts/torso',
          joint: [960, 1170],
          at: [960, 1170],
          children: [
            'self',
            { name: 'chest', at: [1060, 930] },
            {
              name: 'neck',
              at: [1000, 665],
              children: [
                {
                  name: 'head',
                  frame: 'parts/head',
                  joint: [300, 470],
                  at: [975, 538],
                  children: [
                    { name: 'earFar', frame: 'parts/ear-rear', joint: [285, 230], at: [226, 196], rot: -34 },
                    'self',
                    {
                      name: 'face',
                      at: [440, 380],
                      children: [
                        { name: 'nose', at: [510, 390] },
                        { name: 'mouth', at: [440, 470] },
                        { name: 'eyeFar', at: [440, 318] },
                        { name: 'eyeNear', frame: 'face/neutral-eye', at: [438, 318], scale: [0.72, 0.9] },
                      ],
                    },
                    {
                      name: 'beanie',
                      frame: 'parts/beanie-cuff',
                      joint: [860, 590],
                      at: [481, 257],
                      scale: [1.1, 1.1],
                      rot: 9,
                      children: [
                        { name: 'beanieCrown', frame: 'parts/beanie-crown', joint: [612, 610], at: [612, 610], rot: -4 },
                        'self',
                        { name: 'gogglesStrap', frame: 'parts/goggles-strap', joint: [1905, 505], at: [726, 542], scale: [0.6, 0.6], rot: -16 },
                        { name: 'goggles', frame: 'parts/goggles', joint: [1355, 505], at: [896, 512], scale: [0.6, 0.6], rot: 12 },
                      ],
                    },
                    { name: 'overhead', at: [330, -120] },
                  ],
                },
              ],
            },
          ],
        },
        {
          name: 'legUpperNear',
          frame: 'parts/leg-upper-near',
          joint: [834, 1280],
          at: [834, 1280],
          rot: 5,
          children: [
            {
              name: 'legLowerNear',
              frame: 'parts/leg-lower-near',
              joint: [773, 1580],
              at: [855, 1540],
              rot: -3,
              children: ['self', { name: 'footNear', frame: 'parts/foot-near', joint: [745, 1730], at: [745, 1730] }],
            },
            'self',
          ],
        },
        {
          name: 'armUpperNear',
          frame: 'parts/arm-upper-near',
          joint: [1377, 780],
          at: [848, 808],
          rot: 4,
          children: [
            {
              name: 'armLowerNear',
              frame: 'parts/arm-lower-near',
              joint: [1332, 1053],
              at: [1340, 985],
              children: [
                'self',
                { name: 'handNear', frame: 'parts/hand-near', joint: [1462, 1178], at: [1462, 1178], children: ['self', { name: 'gripNear', at: [1528, 1246] }] },
              ],
            },
            'self',
          ],
        },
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
  /** Rest rotation in radians. */
  readonly restRot: number;
}

/** A piece drawn as a mesh whose vertices follow a chain of bones (linear blend skinning). */
class Skin {
  readonly mesh: Mesh;
  /** Rest vertex positions in the skinned bone's local space. */
  private readonly rest: Float32Array;
  /** Per vertex, a weight for each bone of the chain (the skinned bone itself first). */
  private readonly weights: Float32Array;
  /** Joint of each chain bone in the skinned bone's local space, at rest. */
  private readonly joints: [number, number][];

  constructor(
    readonly frame: string,
    joint: [number, number],
    def: SkinDef,
    private readonly chain: Container[],
  ) {
    const a = artInfo(frame);
    const [cols, rows] = def.grid;
    const n = cols * rows;
    const pos = new Float32Array(n * 2);
    const uvs = new Float32Array(n * 2);
    // Arc length along the centre line, and of each chain joint (projected onto it).
    const c = def.centre;
    const cum = [0];
    for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
    const along = (x: number, y: number): number => {
      let best = Infinity;
      let s = 0;
      for (let i = 1; i < c.length; i++) {
        const [x0, y0] = c[i - 1];
        const dx = c[i][0] - x0;
        const dy = c[i][1] - y0;
        const len2 = dx * dx + dy * dy;
        const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2));
        const d = Math.hypot(x0 + t * dx - x, y0 + t * dy - y);
        if (d < best) {
          best = d;
          s = cum[i - 1] + t * (cum[i] - cum[i - 1]);
        }
      }
      return s;
    };
    this.joints = [[0, 0]];
    const jointAlong = [0];
    let sheetJoint = joint;
    for (const node of chain) {
      sheetJoint = [sheetJoint[0] + node.position.x, sheetJoint[1] + node.position.y];
      this.joints.push([sheetJoint[0] - joint[0], sheetJoint[1] - joint[1]]);
      jointAlong.push(along(sheetJoint[0], sheetJoint[1]));
    }
    const k = chain.length + 1;
    this.weights = new Float32Array(n * k);
    const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    for (let r = 0; r < rows; r++) {
      for (let q = 0; q < cols; q++) {
        const i = r * cols + q;
        const u = q / (cols - 1);
        const v = r / (rows - 1);
        const x = a.sheetX + u * a.w;
        const y = a.sheetY + v * a.h;
        pos[i * 2] = x - joint[0];
        pos[i * 2 + 1] = y - joint[1];
        uvs[i * 2] = u;
        uvs[i * 2 + 1] = v;
        // Share of the vertex past each joint; a bone's weight is its share minus the next one's.
        const s = along(x, y);
        let prev = 1;
        for (let j = 1; j <= k; j++) {
          const past = j < k ? smooth((s - jointAlong[j] + def.blend) / (2 * def.blend)) : 0;
          this.weights[i * k + j - 1] = prev - past;
          prev = past;
        }
      }
    }
    const idx: number[] = [];
    for (let r = 0; r < rows - 1; r++) {
      for (let q = 0; q < cols - 1; q++) {
        const i = r * cols + q;
        idx.push(i, i + 1, i + cols, i + 1, i + cols + 1, i + cols);
      }
    }
    this.rest = pos;
    const geometry = new MeshGeometry({ positions: pos.slice(), uvs, indices: new Uint32Array(idx) });
    this.mesh = new Mesh({ geometry, texture: critterTexture(frame) });
  }

  setTexture(t: Texture): void {
    if (this.mesh.texture !== t) this.mesh.texture = t;
  }

  /** Moves the vertices to follow the chain's current rotations. */
  update(): void {
    const k = this.chain.length + 1;
    // Each bone's skinning transform: rest pose -> current pose, in the skinned bone's space.
    const m: number[][] = [[1, 0, 0, 1, 0, 0]];
    let acc = [1, 0, 0, 1, 0, 0];
    for (let j = 0; j < this.chain.length; j++) {
      const node = this.chain[j];
      const cos = Math.cos(node.rotation);
      const sin = Math.sin(node.rotation);
      // acc = acc * (translate(pos) * rotate)
      const [a, b, c, d, tx, ty] = acc;
      const px = node.position.x;
      const py = node.position.y;
      acc = [a * cos + c * sin, b * cos + d * sin, a * -sin + c * cos, b * -sin + d * cos, a * px + c * py + tx, b * px + d * py + ty];
      // Skinning: undo the rest translation of the joint, then apply the current transform.
      const [jx, jy] = this.joints[j + 1];
      const [a2, b2, c2, d2, tx2, ty2] = acc;
      m.push([a2, b2, c2, d2, tx2 - (a2 * jx + c2 * jy), ty2 - (b2 * jx + d2 * jy)]);
    }
    const buf = this.mesh.geometry.getBuffer('aPosition');
    const out = buf.data as Float32Array;
    const rest = this.rest;
    const w = this.weights;
    for (let i = 0; i < rest.length / 2; i++) {
      const x = rest[i * 2];
      const y = rest[i * 2 + 1];
      let ox = 0;
      let oy = 0;
      for (let j = 0; j < k; j++) {
        const wt = w[i * k + j];
        if (wt === 0) continue;
        const t = m[j];
        ox += wt * (t[0] * x + t[2] * y + t[4]);
        oy += wt * (t[1] * x + t[3] * y + t[5]);
      }
      out[i * 2] = ox;
      out[i * 2 + 1] = oy;
    }
    buf.update();
  }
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
  private readonly skins: Skin[] = [];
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
    if (def.frame && def.skin) {
      joint = def.joint!;
    } else if (def.frame) {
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
    const restRot = ((def.rot ?? 0) * Math.PI) / 180;
    node.position.set(restX, restY);
    node.scale.set(sx, sy);
    node.rotation = restRot;
    parent.addChild(node);
    this.bones.set(def.name, { name: def.name, node, sprite, restX, restY, restSX: sx, restSY: sy, restRot });
    const kids = def.children ?? ['self'];
    if (!kids.includes('self')) kids.unshift('self');
    let selfAt = -1;
    for (const k of kids) {
      if (k === 'self') {
        selfAt = node.children.length;
        if (sprite) node.addChild(sprite);
      } else {
        this.build(k, node, joint);
      }
    }
    if (def.frame && def.skin) {
      const chain = def.skin.chain.map((n) => this.bone(n).node);
      const skin = new Skin(def.frame, joint, def.skin, chain);
      node.addChildAt(skin.mesh, selfAt);
      this.skins.push(skin);
    }
  }

  /** Bends skinned pieces (the tail) to their chain's current pose. Call after posing. */
  updateSkins(): void {
    for (const sk of this.skins) sk.update();
  }

  /** Swaps every texture to the current atlas level if it changed since the last call. */
  syncDetail(): void {
    if (this.version === levelVersion) return;
    this.version = levelVersion;
    for (const [sprite, frame] of this.frames) applyFrame(sprite, frame, this.propScale.get(sprite) ?? 1);
    for (const sk of this.skins) sk.setTexture(critterTexture(sk.frame));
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
      if (at === 'gripNear' || at === 'gripFar') {
        // Inside the hand bone, behind the glove, so the paw closes over the handle. Grip points never move off their rest spot.
        s.position.copyFrom(node.position);
        node.parent!.addChildAt(s, 0);
      } else {
        node.addChild(s);
      }
    }
    if (at === 'gripNear' || at === 'gripFar') {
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
