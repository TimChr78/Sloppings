import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { MAT } from '../sim/materials';
import type { Rect, Terrain } from '../sim/terrain';

const CHUNK = 256;

/** Flat debug colours per material: [r, g, b]. Phase 1 replaces this with the material shader. */
const COLORS: Record<number, [number, number, number]> = {
  [MAT.SOIL]: [132, 92, 58],
  [MAT.ROCK]: [118, 124, 116],
  [MAT.STEEL]: [92, 108, 138],
  [MAT.PLANK]: [196, 150, 92],
  [MAT.ONEWAY_LEFT]: [150, 120, 170],
  [MAT.ONEWAY_RIGHT]: [170, 120, 150],
};
/** Colour of tunnels: air that was solid when the level started. */
const DUG: [number, number, number, number] = [44, 32, 26, 235];

interface Chunk {
  x: number;
  y: number;
  w: number;
  h: number;
  data: Uint8Array;
  source: BufferImageSource;
}

/**
 * Draws the material mask as a grid of texture chunks and re-uploads only
 * the chunks touched by digging or building.
 */
export class TerrainView {
  readonly container = new Container();
  private readonly chunks: Chunk[] = [];
  private readonly cols: number;

  constructor(private readonly terrain: Terrain) {
    this.cols = Math.ceil(terrain.width / CHUNK);
    const rows = Math.ceil(terrain.height / CHUNK);
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < this.cols; cx++) {
        const x = cx * CHUNK;
        const y = cy * CHUNK;
        const w = Math.min(CHUNK, terrain.width - x);
        const h = Math.min(CHUNK, terrain.height - y);
        const data = new Uint8Array(w * h * 4);
        const source = new BufferImageSource({ resource: data, width: w, height: h, scaleMode: 'linear' });
        const sprite = new Sprite(new Texture({ source }));
        sprite.position.set(x, y);
        this.container.addChild(sprite);
        const chunk = { x, y, w, h, data, source };
        this.chunks.push(chunk);
        this.paint(chunk);
      }
    }
    terrain.takeDirty();
  }

  /** Re-uploads chunks overlapping the terrain's dirty rectangle. */
  sync(): void {
    const d = this.terrain.takeDirty();
    if (d) this.repaint(d);
  }

  private repaint(r: Rect): void {
    // Edge shading looks one pixel outside the change.
    const x0 = Math.max(0, r.x0 - 1);
    const y0 = Math.max(0, r.y0 - 1);
    for (const c of this.chunks) {
      if (c.x + c.w <= x0 || c.x > r.x1 || c.y + c.h <= y0 || c.y > r.y1) continue;
      this.paint(c);
    }
  }

  private paint(c: Chunk): void {
    const t = this.terrain;
    const { mat, orig, width } = t;
    const out = c.data;
    for (let yy = 0; yy < c.h; yy++) {
      const ty = c.y + yy;
      for (let xx = 0; xx < c.w; xx++) {
        const tx = c.x + xx;
        const i = ty * width + tx;
        const o = (yy * c.w + xx) * 4;
        const m = mat[i];
        if (m === MAT.AIR) {
          if (orig[i]) {
            out[o] = DUG[0];
            out[o + 1] = DUG[1];
            out[o + 2] = DUG[2];
            out[o + 3] = DUG[3];
          } else {
            out[o + 3] = 0;
          }
          continue;
        }
        const [r, g, b] = COLORS[m] ?? [255, 0, 255];
        // Light top edges, darken other edges, darker still on freshly cut faces.
        let shade = 1;
        if (!t.isSolid(tx, ty - 1)) shade = 1.3;
        else if (!t.isSolid(tx - 1, ty) || !t.isSolid(tx + 1, ty) || !t.isSolid(tx, ty + 1)) shade = 0.75;
        if (shade !== 1 && isCut(t, tx, ty)) shade *= 0.8;
        // Cheap per-pixel grain so large areas are not flat.
        const grain = 0.92 + ((((tx * 73856093) ^ (ty * 19349663)) >>> 0) % 17) / 100;
        out[o] = Math.min(255, r * shade * grain);
        out[o + 1] = Math.min(255, g * shade * grain);
        out[o + 2] = Math.min(255, b * shade * grain);
        out[o + 3] = 255;
      }
    }
    c.source.update();
  }
}

/** Whether a solid pixel borders a dug tunnel. */
function isCut(t: Terrain, x: number, y: number): boolean {
  const w = t.width;
  const dug = (xx: number, yy: number) =>
    xx >= 0 && yy >= 0 && xx < w && yy < t.height && t.mat[yy * w + xx] === MAT.AIR && t.orig[yy * w + xx] === 1;
  return dug(x - 1, y) || dug(x + 1, y) || dug(x, y - 1) || dug(x, y + 1);
}
