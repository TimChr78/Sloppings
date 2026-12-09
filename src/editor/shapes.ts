import type { Decor, LevelObject, TerrainOp } from '../sim/level';

/** What the editor can select. */
export type Selection =
  | { kind: 'op'; index: number }
  | { kind: 'object'; index: number }
  | { kind: 'decor'; index: number }
  | { kind: 'camera' };

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Where a handle sits on a box. */
export function handlePoint(b: Box, h: Handle): [number, number] {
  const x = h.includes('w') ? b.x : h.includes('e') ? b.x + b.w : b.x + b.w / 2;
  const y = h.includes('n') ? b.y : h.includes('s') ? b.y + b.h : b.y + b.h / 2;
  return [x, y];
}

/** The box after dragging handle `h` to (x, y); never narrower or shorter than `min`. */
export function resizeBox(b: Box, h: Handle, x: number, y: number, min = 2): Box {
  let x0 = b.x;
  let y0 = b.y;
  let x1 = b.x + b.w;
  let y1 = b.y + b.h;
  if (h.includes('w')) x0 = Math.min(x, x1 - min);
  if (h.includes('e')) x1 = Math.max(x, x0 + min);
  if (h.includes('n')) y0 = Math.min(y, y1 - min);
  if (h.includes('s')) y1 = Math.max(y, y0 + min);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function opBounds(op: TerrainOp): Box {
  switch (op.op) {
    case 'rect':
      return { x: op.x, y: op.y, w: op.w, h: op.h };
    case 'ellipse':
      return { x: op.cx - op.rx, y: op.cy - op.ry, w: op.rx * 2, h: op.ry * 2 };
    case 'poly': {
      const xs = op.points.map((p) => p[0]);
      const ys = op.points.map((p) => p[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
  }
}

/** Even-odd point in polygon. */
export function inPolygon(pts: readonly [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function hitOp(op: TerrainOp, x: number, y: number): boolean {
  switch (op.op) {
    case 'rect':
      return x >= op.x && x <= op.x + op.w && y >= op.y && y <= op.y + op.h;
    case 'ellipse': {
      const dx = (x - op.cx) / op.rx;
      const dy = (y - op.cy) / op.ry;
      return dx * dx + dy * dy <= 1;
    }
    case 'poly':
      return inPolygon(op.points, x, y);
  }
}

export function moveOp(op: TerrainOp, dx: number, dy: number): TerrainOp {
  switch (op.op) {
    case 'rect':
      return { ...op, x: op.x + dx, y: op.y + dy };
    case 'ellipse':
      return { ...op, cx: op.cx + dx, cy: op.cy + dy };
    case 'poly':
      return { ...op, points: op.points.map(([x, y]) => [x + dx, y + dy] as [number, number]) };
  }
}

/** Fits a shape to a new bounding box (polygons scale their points). */
export function fitOp(op: TerrainOp, to: Box, round: (v: number) => number = Math.round): TerrainOp {
  switch (op.op) {
    case 'rect':
      return { ...op, x: round(to.x), y: round(to.y), w: round(to.w), h: round(to.h) };
    case 'ellipse':
      return { ...op, cx: round(to.x + to.w / 2), cy: round(to.y + to.h / 2), rx: Math.max(1, round(to.w / 2)), ry: Math.max(1, round(to.h / 2)) };
    case 'poly': {
      const from = opBounds(op);
      const sx = from.w ? to.w / from.w : 1;
      const sy = from.h ? to.h / from.h : 1;
      return { ...op, points: op.points.map(([x, y]) => [round(to.x + (x - from.x) * sx), round(to.y + (y - from.y) * sy)] as [number, number]) };
    }
  }
}

/** The entrance's clickable marker: the barrel above the spawn point. */
const ENTRANCE_BOX = { w: 36, h: 40 };

export function objectBounds(o: LevelObject): Box {
  if (o.type === 'entrance') return { x: o.x - ENTRANCE_BOX.w / 2, y: o.y - ENTRANCE_BOX.h, w: ENTRANCE_BOX.w, h: ENTRANCE_BOX.h };
  return { x: o.x, y: o.y, w: o.w, h: o.h };
}

export function moveObject(o: LevelObject, dx: number, dy: number): LevelObject {
  return { ...o, x: o.x + dx, y: o.y + dy };
}

/** Resizes an area object; the entrance has a fixed size and only moves. */
export function fitObject(o: LevelObject, to: Box): LevelObject {
  if (o.type === 'entrance') return o;
  return { ...o, x: Math.round(to.x), y: Math.round(to.y), w: Math.max(2, Math.round(to.w)), h: Math.max(2, Math.round(to.h)) };
}

/** A decoration's box, from its height and the art's aspect ratio (width / height). */
export function decorBounds(d: Decor, aspect: number, naturalH: number): Box {
  const h = d.h ?? naturalH;
  const w = h * aspect;
  return { x: d.x - w / 2, y: d.y - h, w, h };
}

/** Square distance from a point to a segment. */
export function segmentDist2(px: number, py: number, [ax, ay]: [number, number], [bx, by]: [number, number]): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  const x = ax + t * dx - px;
  const y = ay + t * dy - py;
  return x * x + y * y;
}
