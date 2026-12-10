import { Container, Geometry, Graphics, Mesh, Shader, Sprite, Texture, TilingSprite } from 'pixi.js';
import { BODY_H, FIRST_RELEASE_TICKS } from '../sim/constants';
import type { Decor } from '../sim/level';
import type { World } from '../sim/world';
import type { Atlas } from './atlas';
import type { FireArt, WaterArt } from './world-styles';

/** Sim px per source-art px for forest objects: the barrel and the arch opening come out ~40 px wide. */
const OBJ_SCALE = 0.1;

// Measured on the delivered sheets (source px; the open entrance is registered onto the closed one).
/** Centre of the entrance's bottom opening, and the top of the chains. */
const ENTRANCE_MOUTH: [number, number] = [565, 790];
const ENTRANCE_CHAIN_TOP = 0;
/** Ticks before the first release when the trapdoor drops. */
const OPEN_LEAD = 14;
/** Arch: centre of the opening and the ground line under the step. */
const EXIT_FLOOR: [number, number] = [577, 915];
const EXIT_PORTAL_CENTRE: [number, number] = [577, 610];
/** Vortex diameter, in source px, as drawn behind the opening (the mask trims it). */
const VORTEX_SIZE = 560;
/** Trap frames: root centre on the source sheet (all share the base line TRAP_BASE). */
const TRAP_ROOTS = [264, 751, 1233, 1733];
const TRAP_BASE = 858;
/** A ready trap opens its jaws when a walker is this close (sim px). */
const TRAP_SENSE = 34;
/** Water (#22): sim px per repeat of the 1024 px wide strips. */
const WATER_REPEAT = 200;
/** Surface strip: the surface line's row, and the strip's height, in texture px. */
const WATER_LINE = 112;

/** Fire (#23): sim px per repeat of the 1024 px strips, and flame frames per second. */
const FIRE_REPEAT = 150;
const FIRE_FPS = 9;
/** Flame strip height (flames plus the glow room above them) at a patch height of 24 sim px; taller patches stretch it. */
const FIRE_FLAME_H = 35;
/** The flames' flat bottom edge sits this far above the ground, hidden in the coal bed. */
const FIRE_FLAME_LIFT = 4;
/** The patch fades out over this many sim px at each end instead of stopping in a straight cut. */
const FIRE_END_FADE = 14;

interface FireView {
  frames: TilingSprite[];
  phase: number;
}

interface WaterView {
  surface: TilingSprite;
  bodyShader: Shader;
  x: number;
  y: number;
}

interface SwayDecor {
  sprite: Sprite;
  baseScaleX: number;
  phase: number;
  speed: number;
  ampDeg: number;
}

const WATER_VERTEX = /* glsl */ `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
out vec2 vWorld;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
  vWorld = aPosition;
}`;

const WATER_FRAGMENT = /* glsl */ `
in vec2 vUV;
in vec2 vWorld;
out vec4 finalColor;
uniform sampler2D uBody;
uniform vec2 uSize;    // pool width, height in sim px
uniform float uRepeat; // sim px per horizontal repeat
uniform float uTime;

void main() {
  float depth = clamp(vUV.y, 0.0, 1.0);
  // Gentle underwater wave ripple, strongest near the sunlit surface.
  float wave = sin(vWorld.x * 0.075 + depth * 5.0 - uTime * 2.1) * 0.008
             + sin(vWorld.x * 0.14 - depth * 7.0 + uTime * 1.6) * 0.004;
  vec2 texUV = vec2((vWorld.x - uTime * 3.2) / uRepeat + wave * (1.0 - depth * 0.45), clamp(depth * 0.96 + 0.02, 0.01, 0.99));
  vec3 col = texture(uBody, texUV).rgb;

  // Dappled animated forest caustics shimmering in the upper half of the pool.
  float c1 = sin(vWorld.x * 0.13 + uTime * 1.9 + sin(depth * 6.0 - uTime * 1.1) * 1.2);
  float c2 = sin(vWorld.x * 0.21 - uTime * 1.4 + depth * 4.5);
  float caustic = pow(max(0.0, c1 * c2), 2.2) * (1.0 - smoothstep(0.05, 0.72, depth));
  col += vec3(0.18, 0.34, 0.30) * caustic * 0.85;

  // Sunlit turquoise upper sheen deepening into shadowy forest-teal near the rocky basin floor.
  col *= mix(vec3(1.06, 1.10, 1.06), vec3(0.56, 0.68, 0.72), smoothstep(0.0, 1.0, depth));

  // Soft shoreline & basin contact darkening so the water settles naturally into its rock pit.
  float pxX = vUV.x * uSize.x;
  float pxY = depth * uSize.y;
  float sideDist = min(pxX, uSize.x - pxX);
  float botDist = uSize.y - pxY;
  float basinAO = smoothstep(0.0, 10.0, sideDist) * smoothstep(0.0, 8.0, botDist);
  col *= mix(0.62, 1.0, basinAO);

  // Subtle top meniscus highlight just beneath the foam strip.
  float topGlow = (1.0 - smoothstep(0.0, 5.0, pxY)) * 0.16;
  col += vec3(0.35, 0.55, 0.50) * topGlow;

  // Semi-transparent so submerged rock shows faintly; softly feathered right at the bottom/side rim.
  float edgeFeather = smoothstep(0.0, 2.5, sideDist) * smoothstep(0.0, 3.0, botDist);
  float alpha = mix(0.80, 0.90, depth) * mix(0.65, 1.0, edgeFeather);
  finalColor = vec4(col * alpha, alpha);
}`;

interface EntranceView {
  node: Container;
  hatch: Container;
  closed: Sprite;
  open: Sprite;
  /** Time the trapdoor dropped, in seconds of view time, or -1. */
  openedAt: number;
}

interface TrapView {
  index: number;
  node: Container;
  frames: Sprite[];
  /** View time the jaws last snapped shut, or -Infinity. */
  snapAt: number;
}

interface ExitView {
  node: Container;
  vortex: Sprite;
  /** Vortex scale before pulsing. */
  base: number;
  /** 1 right after a critter goes through, fading to 0. */
  glow: number;
}

/**
 * Strips repeat sideways only, but the texture repeats both ways, so the top row would be
 * filtered with the bottom one. Sample from the first texel's centre to the last one's.
 */
function insetY(s: TilingSprite): void {
  const texel = s.tileScale.y;
  s.tilePosition.y = -texel / 2;
  s.height -= texel;
  s.y += texel / 2;
}

/** A strip, `w` sim px wide at 2 texels per px, opaque but for a fade at each end. */
function endFade(w: number): Texture {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w * 2));
  c.height = 1;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, c.width, 0);
  const f = Math.min(0.45, FIRE_END_FADE / w);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(f, 'rgba(255,255,255,1)');
  g.addColorStop(1 - f, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, 1);
  return Texture.from(c);
}

interface GlowLight {
  sprite: Sprite;
  baseAlpha: number;
  baseSX: number;
  baseSY: number;
  speed: number;
  amp: number;
  phase: number;
  /** Optional linked exit view so portal light flares when a critter enters. */
  exit?: ExitView;
}

let glowTex: Texture | null = null;
/** Soft radial additive light sprite texture, shared by lanterns, crystals, fire and portals. */
function getGlowTexture(): Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  glowTex = Texture.from(c);
  return glowTex;
}

let shadowTex: Texture | null = null;
/** Soft elliptical contact shadow texture, shared across grounded forest props and landmarks. */
function getGroundShadowTexture(): Texture {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 24;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 12, 2, 32, 12, 30);
  g.addColorStop(0, 'rgba(6, 12, 8, 0.65)');
  g.addColorStop(0.55, 'rgba(6, 12, 8, 0.30)');
  g.addColorStop(1, 'rgba(6, 12, 8, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 24);
  shadowTex = Texture.from(c);
  return shadowTex;
}

interface TrimPiece {
  sprite: Sprite;
  /** World points inside the cliff behind this trim; if all are dug away, the trim fades out. */
  probes: [number, number][];
}

/**
 * Draws a level's entrances and exits from the forest object art (`back`,
 * meant to sit behind the terrain so bases sink into the ground) and
 * placeholder hazards (`front`).
 */
export class LevelObjectsView {
  readonly back = new Container();
  readonly front = new Graphics();
  /** Cliff-edge trim (mossy walls, overhanging root corners, buttresses) layered over terrain and behind critters. */
  readonly terrainTrim = new Container();
  private readonly entrances: EntranceView[] = [];
  private readonly exits: ExitView[] = [];
  private readonly traps: TrapView[] = [];
  /** Decorations drawn in front of the critters. */
  readonly decorFront = new Container();
  /** Water and fire, in front of the critters so a drowning one sinks into the water. */
  readonly hazards = new Container();
  /** Soft additive environmental light pools (lanterns, crystals, fire, exit portals). */
  readonly lights = new Container();
  private readonly pools: WaterView[] = [];
  private readonly fires: FireView[] = [];
  private readonly glows: GlowLight[] = [];
  private readonly sways: SwayDecor[] = [];
  private readonly trims: TrimPiece[] = [];
  private time = 0;

  constructor(
    private readonly atlas: Atlas,
    world: World,
    art?: { water: WaterArt; fire: FireArt },
  ) {
    this.lights.blendMode = 'add';
    for (const d of world.level.decor ?? []) this.addDecor(d);
    world.objects.forEach((o, i) => {
      const d = o.def;
      if (d.type === 'entrance') this.addEntrance(d.x, d.y);
      else if (d.type === 'exit') this.addExit(d.x + d.w / 2, d.y + d.h);
      else if (d.type === 'trap') this.addTrap(i, d.x + d.w / 2, d.y + d.h);
      else if (d.type === 'water' && art) this.addWater(art.water, d.x, d.y, d.w, d.h);
      else if (d.type === 'fire' && art) this.addFire(art.fire, d.x, d.y, d.w, d.h);
    });
  }

  private addLight(
    x: number,
    y: number,
    rx: number,
    ry: number,
    color: number,
    alpha: number,
    speed: number,
    amp: number,
    phase: number,
    exit?: ExitView,
  ): void {
    const s = new Sprite(getGlowTexture());
    s.anchor.set(0.5);
    s.position.set(x, y);
    const sx = (rx * 2) / 128;
    const sy = (ry * 2) / 128;
    s.scale.set(sx, sy);
    s.tint = color;
    s.alpha = alpha;
    this.lights.addChild(s);
    this.glows.push({ sprite: s, baseAlpha: alpha, baseSX: sx, baseSY: sy, speed, amp, phase, exit });
  }

  private addGroundShadow(parent: Container, x: number, y: number, w: number, alpha = 0.52): void {
    const sh = new Sprite(getGroundShadowTexture());
    sh.anchor.set(0.5, 0.5);
    sh.width = w;
    sh.height = Math.max(4, w * 0.24);
    sh.position.set(x, y + 1);
    sh.alpha = alpha;
    parent.addChild(sh);
  }

  private addDecor(d: Decor): void {
    const frame = `decor-${d.name}`;
    if (!this.atlas.has(frame)) {
      console.warn(`no decoration "${d.name}"`);
      return;
    }
    const a = this.atlas.art(frame);
    const s = new Sprite(this.atlas.texture(frame));
    s.anchor.set(0.5, 1);
    const k = d.h ? d.h / a.h : OBJ_SCALE;
    const h = k * a.h;
    const w = k * a.w;
    const sx = ((d.flip ? -1 : 1) * w) / s.texture.width;
    s.scale.set(sx, h / s.texture.height);
    const isCliff = d.name.startsWith('cliff-');
    // Sink the base a little so grounded props meet uneven terrain; cliff trim sits flush at its placed coordinate.
    s.position.set(d.x, isCliff ? d.y : d.y + 2);
    const target = isCliff ? this.terrainTrim : d.front ? this.decorFront : this.back;
    if (!isCliff && d.name !== 'swing' && d.name !== 'bridge') {
      this.addGroundShadow(target, d.x, d.y, w * (d.name === 'lantern' ? 0.55 : 0.85), d.name === 'fern' ? 0.36 : 0.52);
    }
    target.addChild(s);
    if (isCliff) {
      // Probe inside the attachment side of the cliff trim so if a player digs/explodes the cliff away, it dissolves cleanly.
      const attachRight = d.name === 'cliff-corner-l' || d.name === 'cliff-base';
      const side = (attachRight ? 1 : -1) * (d.flip ? -1 : 1);
      const frac = d.name === 'cliff-base' ? 0.45 : 0.28;
      const px = Math.round(d.x + side * w * frac);
      this.trims.push({
        sprite: s,
        probes:
          d.name === 'cliff-base'
            ? [
                [px, Math.round(d.y - h * 0.25)],
                [px, Math.round(d.y - h * 0.55)],
              ]
            : [
                [px, Math.round(d.y - h * 0.35)],
                [px, Math.round(d.y - h * 0.68)],
              ],
      });
    }
    if (d.name === 'fern') {
      this.sways.push({ sprite: s, baseScaleX: sx, phase: d.x * 0.07, speed: 1.5, ampDeg: 2.1 });
    }
    // Soft additive light pools for emissive forest decorations.
    if (d.name === 'lantern') {
      const lx = d.x + (d.flip ? -h * 0.14 : h * 0.14);
      this.addLight(lx, d.y - h * 0.56, h * 1.45, h * 1.45, 0xffb84d, 0.34, 4.2, 0.12, d.x * 0.13);
    } else if (d.name === 'crystal') {
      this.addLight(d.x, d.y - h * 0.48, h * 1.65, h * 1.5, 0x52f2a2, 0.28, 1.8, 0.15, d.x * 0.19);
    } else if (d.name === 'mushrooms') {
      this.addLight(d.x, d.y - h * 0.45, h * 1.35, h * 1.1, 0xffd078, 0.16, 1.3, 0.1, d.x * 0.23);
    }
  }

  private addWater(art: WaterArt, x: number, y: number, w: number, h: number): void {
    const k = WATER_REPEAT / art.body.width;
    // Animated caustic water-body shader with wave distortion, depth gradient and soft rock-basin edges.
    const top = Math.min(3, h / 2);
    const by = y + top;
    const bh = Math.max(1, h - top);
    const geometry = new Geometry({
      attributes: {
        aPosition: new Float32Array([x, by, x + w, by, x + w, by + bh, x, by + bh]),
        aUV: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      },
      indexBuffer: [0, 1, 2, 0, 2, 3],
    });
    const bodyShader = Shader.from({
      gl: { vertex: WATER_VERTEX, fragment: WATER_FRAGMENT },
      resources: {
        uBody: art.body.source,
        waterUniforms: {
          uSize: { value: [w, bh], type: 'vec2<f32>' },
          uRepeat: { value: WATER_REPEAT, type: 'f32' },
          uTime: { value: 0, type: 'f32' },
        },
      },
    });
    const body = new Mesh({ geometry, shader: bodyShader });
    // The surface strip's line sits on the pool's top; its foam and lily pads reach above it.
    const above = WATER_LINE * k;
    const surface = new TilingSprite({ texture: art.surface, width: w, height: Math.min(art.surface.height * k, above + h) });
    surface.position.set(x, y - above);
    surface.tileScale.set(k);
    this.hazards.addChild(body, surface);
    this.pools.push({ surface, bodyShader, x, y });
  }

  private addFire(art: FireArt, x: number, y: number, w: number, h: number): void {
    const k = FIRE_REPEAT / art.base.width;
    const ground = y + h;
    // Flames: one sprite per frame, cross-faded in turn; taller patches get taller flames.
    const flameH = (FIRE_FLAME_H * h) / 24;
    const node = new Container();
    const frames = art.frames.map((tex) => {
      const s = new TilingSprite({ texture: tex, width: w, height: flameH });
      s.position.set(x, ground - FIRE_FLAME_LIFT - flameH);
      s.tileScale.set(k, flameH / tex.height);
      s.tilePosition.x = -x;
      insetY(s);
      node.addChild(s);
      return s;
    });
    // The coal bed in front hides the flames' flat bottom edge; it sinks a little into the ground.
    const baseH = art.base.height * k;
    const base = new TilingSprite({ texture: art.base, width: w, height: baseH });
    base.position.set(x, ground + 2 - baseH);
    base.tileScale.set(k);
    base.tilePosition.x = -x;
    insetY(base);
    node.addChild(base);
    const mask = new Sprite(endFade(w));
    const top = ground - FIRE_FLAME_LIFT - flameH - 2;
    mask.position.set(x, top);
    mask.setSize(w, ground + 4 - top);
    node.addChild(mask);
    node.mask = mask;
    this.hazards.addChild(node);
    this.fires.push({ frames, phase: (x * 0.37) % 4 });
    // Warm flickering firelight pool over the hearth and nearby terrain.
    this.addLight(x + w / 2, ground - h * 0.45, w * 0.8 + 26, h * 1.8 + 20, 0xff7a22, 0.34, 7.5, 0.18, x * 0.31);
  }

  private addTrap(index: number, x: number, floorY: number): void {
    const node = new Container();
    node.position.set(x, floorY + 2);
    node.scale.set(OBJ_SCALE);
    const frames = TRAP_ROOTS.map((rx, i) => {
      const s = this.atlas.sheetSprite(`trap-${i}`);
      s.position.x -= rx;
      s.position.y -= TRAP_BASE;
      s.visible = i === 0;
      node.addChild(s);
      return s;
    });
    this.addGroundShadow(this.back, x, floorY, 44, 0.54);
    this.back.addChild(node);
    this.traps.push({ index, node, frames, snapAt: -Infinity });
  }

  /** A trap caught a critter. */
  snapTrap(objectIndex: number): void {
    const t = this.traps.find((x) => x.index === objectIndex);
    if (t) t.snapAt = this.time;
  }

  private addEntrance(x: number, y: number): void {
    const node = new Container();
    // The mouth sits a little above the spawn point, so a critter's head starts inside the barrel.
    node.position.set(x, y - BODY_H + 2);
    node.scale.set(OBJ_SCALE);
    const hatch = new Container();
    hatch.pivot.set(ENTRANCE_MOUTH[0], ENTRANCE_CHAIN_TOP);
    hatch.position.set(0, ENTRANCE_CHAIN_TOP - ENTRANCE_MOUTH[1]);
    const closed = this.atlas.sheetSprite('entrance-closed');
    const open = this.atlas.sheetSprite('entrance-open');
    open.visible = false;
    // Chains run on up to the top of the level.
    const chainArt = this.atlas.art('entrance-chain');
    const above = (y - BODY_H + 2) / OBJ_SCALE + ENTRANCE_CHAIN_TOP - ENTRANCE_MOUTH[1] + 4;
    const chain = new TilingSprite({ texture: this.atlas.texture('entrance-chain'), width: chainArt.w, height: Math.max(0, above) });
    chain.tileScale.set(chainArt.w / chain.texture.width, chainArt.h / chain.texture.height);
    chain.position.set(chainArt.sheetX, ENTRANCE_CHAIN_TOP - Math.max(0, above) + 2);
    hatch.addChild(chain, closed, open);
    node.addChild(hatch);
    this.back.addChild(node);
    this.entrances.push({ node, hatch, closed, open, openedAt: -1 });
  }

  private addExit(x: number, floorY: number): void {
    const node = new Container();
    node.position.set(x, floorY);
    node.scale.set(OBJ_SCALE);
    const inner = new Container();
    inner.position.set(-EXIT_FLOOR[0], -EXIT_FLOOR[1]);
    const vortex = new Sprite(this.atlas.texture('vortex'));
    vortex.anchor.set(0.5);
    const base = VORTEX_SIZE / vortex.texture.width;
    vortex.scale.set(base);
    vortex.position.set(...EXIT_PORTAL_CENTRE);
    const mask = this.atlas.sheetSprite('exit-opening');
    vortex.mask = mask;
    const arch = this.atlas.sheetSprite('exit-arch');
    inner.addChild(mask, vortex, arch);
    node.addChild(inner);
    this.addGroundShadow(this.back, x, floorY, 82, 0.56);
    this.back.addChild(node);
    const ev: ExitView = { node, vortex, base, glow: 0 };
    this.exits.push(ev);
    const portalY = floorY + (EXIT_PORTAL_CENTRE[1] - EXIT_FLOOR[1]) * OBJ_SCALE;
    this.addLight(x, portalY, 58, 62, 0x45c8ff, 0.32, 2.2, 0.14, x * 0.17, ev);
  }

  /** A critter went through the exit nearest (x, y): the vortex flares. */
  flareExit(x: number, y: number): void {
    let best: ExitView | null = null;
    let bestD = Infinity;
    for (const e of this.exits) {
      const d = Math.hypot(e.node.x - x, e.node.y - y);
      if (d < bestD) (best = e), (bestD = d);
    }
    if (best) best.glow = 1;
  }

  /** `dt` in seconds of game time (0 while paused). */
  update(world: World, dt: number): void {
    this.time += dt;
    const t = this.time;
    const opening = world.tick >= FIRST_RELEASE_TICKS - OPEN_LEAD;
    for (const [i, e] of this.entrances.entries()) {
      if (opening && e.openedAt < 0) {
        e.openedAt = t;
        e.closed.visible = false;
        e.open.visible = true;
      }
      // Idle sway on the chains; the trapdoor dropping gives it a kick that dies away.
      const since = e.openedAt < 0 ? Infinity : t - e.openedAt;
      const kick = since < 3 ? 2.5 * Math.exp(-since * 1.6) * Math.sin(since * 7) : 0;
      e.hatch.angle = 0.6 * Math.sin(t * 0.9 + i * 1.7) + kick;
    }
    for (const x of this.exits) {
      x.glow = Math.max(0, x.glow - dt * 2.5);
      x.vortex.rotation -= dt * (1.4 + 3 * x.glow);
      x.vortex.scale.set(x.base * (1 + 0.03 * Math.sin(t * 3) + 0.08 * x.glow));
    }
    for (const tr of this.traps) this.updateTrap(tr, world, t);
    for (const f of this.fires) {
      // Frame i fades in as frame i-1 fades out; the four loop.
      const pos = (t * FIRE_FPS + f.phase) % 4;
      const i = Math.floor(pos);
      const blend = pos - i;
      f.frames.forEach((s, j) => (s.alpha = j === i ? 1 - blend : j === (i + 1) % 4 ? blend : 0));
    }
    for (const p of this.pools) {
      // Tile from world x so neighbouring pools line up; surface drifts gently while body ripples & shimmers.
      p.surface.tilePosition.x = -p.x + t * 7;
      p.surface.y = p.y - WATER_LINE * p.surface.tileScale.y + 0.6 * Math.sin(t * 1.4);
      p.bodyShader.resources.waterUniforms.uniforms.uTime = t;
    }
    for (const sw of this.sways) {
      sw.sprite.angle = sw.ampDeg * Math.sin(t * sw.speed + sw.phase);
    }
    if (world.terrain) {
      for (const tr of this.trims) {
        const supported = tr.probes.some(([px, py]) => world.terrain.isSolid(px, py));
        const want = supported ? 1 : 0;
        if (tr.sprite.alpha !== want) {
          tr.sprite.alpha = Math.max(0, Math.min(1, tr.sprite.alpha + (want - tr.sprite.alpha) * Math.min(1, dt * 8)));
        }
      }
    }
    for (const l of this.glows) {
      const wave = 1 + l.amp * (0.65 * Math.sin(t * l.speed + l.phase) + 0.35 * Math.sin(t * l.speed * 2.3 + l.phase));
      const flare = l.exit ? l.exit.glow : 0;
      l.sprite.alpha = Math.min(0.95, l.baseAlpha * wave + 0.38 * flare);
      const sc = 1 + 0.06 * (wave - 1) + 0.24 * flare;
      l.sprite.scale.set(l.baseSX * sc, l.baseSY * sc);
    }
    this.drawHazards(world, t);
  }

  private updateTrap(tr: TrapView, world: World, t: number): void {
    const busy = world.objects[tr.index].busy > 0;
    const since = t - tr.snapAt;
    let frame = 0;
    let wobble = 0;
    if (since < 0.12) frame = 1;
    else if (since < 0.6) (frame = 2), (wobble = 4 * Math.sin(since * 40) * (0.6 - since));
    else if (busy) (frame = 3), (wobble = 1.5 * Math.sin(t * 9));
    else {
      const near = world.critters.some((c) => c.alive && c.state === 'walk' && Math.abs(c.x - tr.node.x) < TRAP_SENSE && Math.abs(c.y - tr.node.y) < 20);
      frame = near ? 1 : 0;
      wobble = 1.2 * Math.sin(t * 1.3 + tr.index);
    }
    tr.frames.forEach((s, i) => (s.visible = i === frame));
    tr.node.angle = wobble;
  }

  /** Placeholders for water and fire when the world has no art for them. */
  private drawHazards(world: World, t: number): void {
    const g = this.front.clear();
    for (const o of world.objects) {
      const d = o.def;
      switch (d.type) {
        case 'water':
          if (this.pools.length) break;
          g.rect(d.x, d.y, d.w, d.h).fill({ color: 0x3a8fd0, alpha: 0.7 });
          break;
        case 'fire':
          if (this.fires.length) break;
          g.rect(d.x, d.y, d.w, d.h).fill({ color: 0xff7a1a, alpha: 0.55 + 0.15 * Math.sin(t * 9) });
          break;
      }
    }
  }

  destroy(): void {
    this.back.destroy({ children: true });
    this.terrainTrim.destroy({ children: true });
    this.decorFront.destroy({ children: true });
    this.hazards.destroy({ children: true });
    this.lights.destroy({ children: true });
    this.front.destroy();
  }
}
