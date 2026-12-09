import { Container, TilingSprite, type Texture } from 'pixi.js';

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

/**
 * Screen-space parallax layers. Each tiles horizontally only, keeps its
 * aspect ratio, and is anchored to the bottom of the screen when the camera
 * is at the bottom of the level, rising slightly as the camera goes up.
 */
export class Backdrop {
  readonly container = new Container();
  private readonly sprites: { s: TilingSprite; layer: BackdropLayer }[] = [];

  constructor(layers: BackdropLayer[]) {
    for (const layer of layers) {
      const s = new TilingSprite({ texture: layer.texture });
      s.tint = layer.tint;
      this.container.addChild(s);
      this.sprites.push({ s, layer });
    }
  }

  update(cam: CameraState): void {
    for (const { s, layer } of this.sprites) {
      const tex = layer.texture;
      const h = cam.screenH * layer.heightFrac;
      const scale = h / tex.height;
      s.width = cam.screenW;
      s.height = h;
      s.tileScale.set(scale);
      s.tilePosition.x = -cam.x * cam.zoom * layer.parallax;
      s.tilePosition.y = 0;
      // Bottom-aligned at the level's bottom; shifts down as the camera moves up.
      const rise = (cam.maxY - cam.y) * cam.zoom * layer.parallaxY;
      s.y = cam.screenH - h + rise;
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
