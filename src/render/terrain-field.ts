import { MAT } from '../sim/materials';
import type { Rect, Terrain } from '../sim/terrain';

/** How far (sim px) surface decorations reach from a surface, each way. */
export const FIELD_RANGE = 127;
/** Encoded "no surface in range". Real distances are stored as 128 + d, d in [-FIELD_RANGE, FIELD_RANGE]. */
export const NO_SURFACE = 0;

/**
 * Per-pixel data the terrain shader needs, packed RGBA8:
 *  R: 255 if solid (sampled with linear filtering for smooth edges)
 *  G: signed distance to the nearest natural *top* surface in the column
 *     (positive in the air above it, <= 0 inside the ground below it)
 *  B: signed distance to the nearest natural *underside* (positive in the
 *     air below an overhang, <= 0 inside the ground above it)
 *  A: material id * 32 + 16 if the pixel was solid at level start
 *
 * A surface is "natural" if it was there at level start and faces air that
 * was never solid: grass grows on original ledges, not on tunnel floors or
 * builder planks.
 *
 * Writes the w×h region at (x0, y0) into `out`, an image `stride` texels wide, with the
 * region's corner at texel (outX, outY): so a small changed area can be re-packed in place.
 * Each texel depends only on its own column within FIELD_RANGE above and below.
 */
export function packTerrain(
  t: Terrain,
  x0: number,
  y0: number,
  w: number,
  h: number,
  out: Uint8Array,
  stride = w,
  outX = 0,
  outY = 0,
): void {
  const { width, height, mat, orig } = t;
  const solidAt = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mat[y * width + x] !== MAT.AIR;
  const origAt = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && orig[y * width + x] === 1;
  // Steel plates and builder planks are man-made and do not sprout forest grass or roots.
  const organicAt = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const m = mat[y * width + x];
    return m !== MAT.AIR && m !== MAT.STEEL && m !== MAT.PLANK;
  };
  const naturalTop = (x: number, y: number) => organicAt(x, y) && origAt(x, y) && !solidAt(x, y - 1) && !origAt(x, y - 1);
  const naturalUnder = (x: number, y: number) => organicAt(x, y) && origAt(x, y) && !solidAt(x, y + 1) && !origAt(x, y + 1);

  const top = new Int16Array(h);
  const under = new Int16Array(h);
  for (let col = 0; col < w; col++) {
    const x = x0 + col;
    columnField(x, y0, h, solidAt, naturalTop, naturalUnder, top, under);
    for (let row = 0; row < h; row++) {
      const y = y0 + row;
      const o = ((outY + row) * stride + outX + col) * 4;
      const inside = x >= 0 && y >= 0 && x < width && y < height;
      const i = y * width + x;
      const m = inside ? mat[i] : MAT.AIR;
      out[o] = m !== MAT.AIR ? 255 : 0;
      out[o + 1] = top[row];
      out[o + 2] = under[row];
      out[o + 3] = inside ? m * 32 + (orig[i] ? 16 : 0) : 0;
    }
  }
}

/**
 * Brings a packed image (`fw`×`fh` texels whose corner is at world (ox, oy)) up to date after
 * terrain changed inside `r`. A texel depends only on its own column within FIELD_RANGE above
 * and below, so only the changed columns over that height are re-packed: a dig touches a few
 * columns instead of whole chunks. Returns false if the change doesn't reach this image.
 */
export function repackChange(t: Terrain, r: Rect, ox: number, oy: number, fw: number, fh: number, out: Uint8Array): boolean {
  const x0 = Math.max(r.x0, ox);
  const x1 = Math.min(r.x1, ox + fw);
  const y0 = Math.max(r.y0 - FIELD_RANGE - 1, oy);
  const y1 = Math.min(r.y1 + FIELD_RANGE + 1, oy + fh);
  if (x0 >= x1 || y0 >= y1) return false;
  packTerrain(t, x0, y0, x1 - x0, y1 - y0, out, fw, x0 - ox, y0 - oy);
  return true;
}

/**
 * Fills top/under (encoded) for rows y0..y0+h-1 of column x. Two linear
 * passes over the window extended by FIELD_RANGE: downward tracks where the
 * current run began, upward where it ends.
 */
function columnField(
  x: number,
  y0: number,
  h: number,
  solidAt: (x: number, y: number) => boolean,
  naturalTop: (x: number, y: number) => boolean,
  naturalUnder: (x: number, y: number) => boolean,
  top: Int16Array,
  under: Int16Array,
): void {
  const R = FIELD_RANGE;
  top.fill(NO_SURFACE);
  under.fill(NO_SURFACE);
  const ys = y0 - R - 1;
  const ye = y0 + h + R + 1;

  // Downward: distance from the start of the current run.
  let prevSolid = solidAt(x, ys);
  let runStart = ys;
  for (let y = ys + 1; y < y0 + h; y++) {
    const solid = solidAt(x, y);
    if (solid !== prevSolid) runStart = y;
    prevSolid = solid;
    if (y < y0) continue;
    const d = y - runStart;
    if (solid) {
      // inside ground: depth below this run's top
      if (d <= R && naturalTop(x, runStart)) top[y - y0] = 128 - d;
    } else if (d + 1 <= R && naturalUnder(x, runStart - 1)) {
      // in air: distance below the overhang that ended at runStart - 1
      under[y - y0] = 128 + d + 1;
    }
  }

  // Upward: distance to the end of the current run.
  prevSolid = solidAt(x, ye);
  let runEnd = ye;
  for (let y = ye - 1; y >= y0; y--) {
    const solid = solidAt(x, y);
    if (solid !== prevSolid) runEnd = y;
    prevSolid = solid;
    if (y >= y0 + h) continue;
    const d = runEnd - y;
    if (solid) {
      if (d <= R && naturalUnder(x, runEnd)) under[y - y0] = 128 - d;
    } else if (d + 1 <= R && naturalTop(x, runEnd + 1)) {
      top[y - y0] = 128 + d + 1;
    }
  }
}
