import { MAT, canClear } from './materials';

export interface Rect {
  x0: number;
  y0: number;
  /** Exclusive. */
  x1: number;
  /** Exclusive. */
  y1: number;
}

export interface CarveResult {
  /** Pixels removed. */
  cleared: number;
  /** Solid pixels inside the shape that could not be removed. */
  blocked: number;
}

/**
 * Material mask: one byte per sim pixel. `orig` records which pixels were
 * solid when the level started, so the renderer can tell a freshly dug cut
 * from an original surface. Changes are accumulated in `dirty` for the
 * renderer to re-upload; the simulation never reads it.
 */
export class Terrain {
  readonly mat: Uint8Array;
  readonly orig: Uint8Array;
  dirty: Rect | null = null;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.mat = new Uint8Array(width * height);
    this.orig = new Uint8Array(width * height);
  }

  /** Snapshot the current mask as the level's original terrain. */
  sealOriginal(): void {
    for (let i = 0; i < this.mat.length; i++) this.orig[i] = this.mat[i] !== MAT.AIR ? 1 : 0;
    this.markDirty(0, 0, this.width, this.height);
  }

  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return MAT.AIR;
    return this.mat[y * this.width + x];
  }

  isSolid(x: number, y: number): boolean {
    return this.get(x, y) !== MAT.AIR;
  }

  /** Writes a material without any rules (level construction only). */
  set(x: number, y: number, m: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.mat[y * this.width + x] = m;
  }

  /** Whether any pixel in the rectangle is solid. */
  anySolid(x: number, y: number, w: number, h: number): boolean {
    const r = this.clip(x, y, w, h);
    for (let yy = r.y0; yy < r.y1; yy++) {
      const row = yy * this.width;
      for (let xx = r.x0; xx < r.x1; xx++) if (this.mat[row + xx] !== MAT.AIR) return true;
    }
    return false;
  }

  /** Whether any pixel in the rectangle can be removed by a carve heading `dir`. */
  anyClearable(x: number, y: number, w: number, h: number, dir: number): boolean {
    const r = this.clip(x, y, w, h);
    for (let yy = r.y0; yy < r.y1; yy++) {
      const row = yy * this.width;
      for (let xx = r.x0; xx < r.x1; xx++) if (canClear(this.mat[row + xx], dir)) return true;
    }
    return false;
  }

  /**
   * Removes every clearable pixel in the box for which `inside(x, y)` holds.
   * `dir` is the carving direction (see canClear).
   */
  carve(
    x: number,
    y: number,
    w: number,
    h: number,
    dir: number,
    inside?: (px: number, py: number) => boolean,
  ): CarveResult {
    const r = this.clip(x, y, w, h);
    let cleared = 0;
    let blocked = 0;
    for (let yy = r.y0; yy < r.y1; yy++) {
      const row = yy * this.width;
      for (let xx = r.x0; xx < r.x1; xx++) {
        const m = this.mat[row + xx];
        if (m === MAT.AIR) continue;
        if (inside && !inside(xx, yy)) continue;
        if (canClear(m, dir)) {
          this.mat[row + xx] = MAT.AIR;
          cleared++;
        } else {
          blocked++;
        }
      }
    }
    if (cleared > 0) this.markDirty(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    return { cleared, blocked };
  }

  carveRect(x: number, y: number, w: number, h: number, dir: number): CarveResult {
    return this.carve(x, y, w, h, dir);
  }

  /** Carves an ellipse; rows at or below `maxY` (exclusive) only when given. */
  carveEllipse(cx: number, cy: number, rx: number, ry: number, dir: number, maxY = Infinity): CarveResult {
    const rx2 = rx * rx;
    const ry2 = ry * ry;
    const lim = rx2 * ry2;
    return this.carve(cx - rx, cy - ry, rx * 2 + 1, ry * 2 + 1, dir, (px, py) => {
      if (py >= maxY) return false;
      const dx = px - cx;
      const dy = py - cy;
      return dx * dx * ry2 + dy * dy * rx2 <= lim;
    });
  }

  carveDisc(cx: number, cy: number, r: number, dir: number): CarveResult {
    return this.carveEllipse(cx, cy, r, r, dir);
  }

  /** Fills air pixels only (builder planks never overwrite terrain). */
  fill(x: number, y: number, w: number, h: number, m: number): number {
    const r = this.clip(x, y, w, h);
    let filled = 0;
    for (let yy = r.y0; yy < r.y1; yy++) {
      const row = yy * this.width;
      for (let xx = r.x0; xx < r.x1; xx++) {
        if (this.mat[row + xx] === MAT.AIR) {
          this.mat[row + xx] = m;
          filled++;
        }
      }
    }
    if (filled > 0) this.markDirty(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    return filled;
  }

  markDirty(x: number, y: number, w: number, h: number): void {
    const x1 = x + w;
    const y1 = y + h;
    if (!this.dirty) {
      this.dirty = { x0: x, y0: y, x1, y1 };
    } else {
      const d = this.dirty;
      d.x0 = Math.min(d.x0, x);
      d.y0 = Math.min(d.y0, y);
      d.x1 = Math.max(d.x1, x1);
      d.y1 = Math.max(d.y1, y1);
    }
  }

  /** Returns and resets the accumulated dirty rectangle. */
  takeDirty(): Rect | null {
    const d = this.dirty;
    this.dirty = null;
    return d;
  }

  private clip(x: number, y: number, w: number, h: number): Rect {
    return {
      x0: Math.max(0, Math.floor(x)),
      y0: Math.max(0, Math.floor(y)),
      x1: Math.min(this.width, Math.floor(x + w)),
      y1: Math.min(this.height, Math.floor(y + h)),
    };
  }
}
