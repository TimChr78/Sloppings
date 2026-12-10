import { Container, Sprite, Texture, TilingSprite } from 'pixi.js';

export interface BackdropLayer {
  texture: Texture;
  /** Horizontal parallax: 0 = fixed to the screen, 1 = moves with the level. */
  parallax: number;
  /** Vertical parallax, usually smaller than horizontal. */
  parallaxY: number;
  /** Layer height as a fraction of the screen height. */
  heightFrac: number;
  /** Colour multiplier, to push layers back (lower = darker, hazier). */
  tint: number;
}

export interface CameraState {
  /** Camera position in sim px. */
  x: number;
  y: number;
  zoom: number;
  /** Largest camera y for this level and zoom, so layers sit at the bottom when the camera does. */
  maxY: number;
  screenW: number;
  screenH: number;
}

interface GodRay {
  sprite: Sprite;
  /** Normalized horizontal anchor (0..1.4) in screen space before parallax. */
  baseX: number;
  widthFrac: number;
  angle: number;
  baseAlpha: number;
  speed: number;
  phase: number;
}

let rayTex: Texture | null = null;
/** Soft diagonal sunbeam gradient texture, shared across backdrops. */
function getRayTexture(): Texture {
  if (rayTex) return rayTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  // Horizontal bell curve across the beam width, fading softly toward the bottom.
  const img = ctx.createImageData(128, 256);
  for (let y = 0; y < 256; y++) {
    const v = y / 255;
    // Strong near the top canopy, feathering smoothly out before the bottom edge.
    const vy = Math.pow(1 - v, 1.35) * Math.min(1, v * 8);
    for (let x = 0; x < 128; x++) {
      const u = (x / 127) * 2 - 1; // -1..1
      const vx = Math.max(0, 1 - u * u);
      const a = Math.round(vx * vx * vy * 255);
      const i = (y * 128 + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 244;
      img.data[i + 2] = 198;
      img.data[i + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
  rayTex = Texture.from(c);
  return rayTex;
}

/**
 * Screen-space parallax layers plus soft animated forest god-rays. Each layer
 * tiles horizontally, keeps its aspect ratio, stays guaranteed to cover the
 * entire viewport vertically (never revealing a top-edge cutoff), and shifts
 * gently with vertical camera movement.
 */
export class Backdrop {
  readonly container = new Container();
  private readonly sprites: { s: TilingSprite; layer: BackdropLayer }[] = [];
  private readonly raysLayer = new Container();
  private readonly rays: GodRay[] = [];
  private time = 0;

  constructor(layers: BackdropLayer[]) {
    for (const layer of layers) {
      const s = new TilingSprite({ texture: layer.texture });
      s.tint = layer.tint;
      this.container.addChild(s);
      this.sprites.push({ s, layer });
    }
    // Warm sunlit forest shafts slanting from the top-left canopy between far and mid trees.
    this.raysLayer.blendMode = 'add';
    const rayDefs: Omit<GodRay, 'sprite'>[] = [
      { baseX: 0.14, widthFrac: 0.16, angle: -0.34, baseAlpha: 0.11, speed: 0.32, phase: 0.4 },
      { baseX: 0.36, widthFrac: 0.22, angle: -0.31, baseAlpha: 0.13, speed: 0.24, phase: 1.9 },
      { baseX: 0.62, widthFrac: 0.18, angle: -0.35, baseAlpha: 0.1, speed: 0.28, phase: 3.3 },
      { baseX: 0.88, widthFrac: 0.2, angle: -0.32, baseAlpha: 0.09, speed: 0.21, phase: 4.8 },
    ];
    for (const def of rayDefs) {
      const sp = new Sprite(getRayTexture());
      sp.anchor.set(0.5, 0);
      sp.rotation = def.angle;
      this.raysLayer.addChild(sp);
      this.rays.push({ ...def, sprite: sp });
    }
    // Insert sunbeams right behind the closest midground tree layer (if 2+ layers exist) so trunks silhouette against the light!
    const insertAt = Math.max(1, this.sprites.length - 1);
    this.container.addChildAt(this.raysLayer, insertAt);
  }

  update(cam: CameraState, dt = 0): void {
    this.time += dt;
    for (const { s, layer } of this.sprites) {
      const tex = layer.texture;
      // Ensure enough vertical headroom so scrolling up never exposes the layer's top edge!
      const rise = Math.max(0, (cam.maxY - cam.y) * cam.zoom * layer.parallaxY);
      const minH = cam.screenH + rise + 2;
      const h = Math.max(cam.screenH * layer.heightFrac, minH);
      const scale = h / tex.height;
      s.width = cam.screenW;
      s.height = h;
      s.tileScale.set(scale);
      s.tilePosition.x = -cam.x * cam.zoom * layer.parallax;
      s.tilePosition.y = 0;
      s.y = Math.min(0, cam.screenH - h + rise);
    }
    // Gently breathing, parallax-drifting sunbeams from top-left.
    const t = this.time;
    const span = cam.screenW * 1.45;
    for (const r of this.rays) {
      const rawX = r.baseX * span - cam.x * cam.zoom * 0.22 + Math.sin(t * r.speed * 0.5 + r.phase) * 26;
      const x = (((rawX % span) + span) % span) - cam.screenW * 0.22;
      r.sprite.position.set(x, -cam.screenH * 0.08);
      r.sprite.width = cam.screenW * r.widthFrac;
      r.sprite.height = cam.screenH * 1.25;
      r.sprite.alpha = r.baseAlpha * (0.72 + 0.28 * Math.sin(t * r.speed + r.phase));
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
