import { TICK_RATE } from './constants';
import { MATERIAL_BY_NAME, MAT } from './materials';
import { Terrain } from './terrain';

export const SKILLS = ['climber', 'floater', 'bomber', 'blocker', 'builder', 'basher', 'miner', 'digger'] as const;
export type Skill = (typeof SKILLS)[number];

export type TerrainOp =
  | { op: 'rect'; mat: string; x: number; y: number; w: number; h: number; erase?: boolean }
  | { op: 'ellipse'; mat: string; cx: number; cy: number; rx: number; ry: number; erase?: boolean }
  | { op: 'poly'; mat: string; points: [number, number][]; erase?: boolean };

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LevelObject =
  /** Critters spawn with their feet at (x, y). */
  | { type: 'entrance'; x: number; y: number; dir?: 1 | -1 }
  | ({ type: 'exit' } & Area)
  | ({ type: 'water' } & Area)
  | ({ type: 'fire' } & Area)
  /** Kills one walker, then needs `cooldown` seconds to reset. */
  | ({ type: 'trap'; cooldown?: number } & Area);

/** A decoration from the world's prop art, standing with its base centre at (x, y). */
export interface Decor {
  name: string;
  x: number;
  y: number;
  /** Height in sim px (default: the prop's natural size). */
  h?: number;
  flip?: boolean;
  /** Draw in front of terrain and critters instead of behind the terrain. */
  front?: boolean;
}

export interface LevelDef {
  id: string;
  name: string;
  world: string;
  tier: string;
  width: number;
  height: number;
  seed?: number;
  total: number;
  required: number;
  /** Minimum (and starting) release rate, 1..99. */
  releaseRate: number;
  /** Time limit in seconds. */
  timeLimit: number;
  skills: Partial<Record<Skill, number>>;
  terrain: TerrainOp[];
  objects: LevelObject[];
  /** Scenery only: the simulation never reads it. */
  decor?: Decor[];
  camera?: { x: number; y: number };
}

export interface Replay {
  version: 1;
  level: string;
  commands: Command[];
}

/** Player inputs, applied before the step of tick `tick + 1`. */
export type Command =
  | { tick: number; type: 'assign'; critter: number; skill: Skill }
  | { tick: number; type: 'rate'; value: number }
  | { tick: number; type: 'nuke' };

/** A command before it is stamped with the tick it was applied at. */
export type CommandInput = { [K in Command['type']]: Omit<Extract<Command, { type: K }>, 'tick'> }[Command['type']];

export function timeLimitTicks(level: LevelDef): number {
  return Math.round(level.timeLimit * TICK_RATE);
}

/** Rasterises a level's terrain ops into a material mask. */
export function buildTerrain(level: LevelDef): Terrain {
  const t = new Terrain(level.width, level.height);
  for (const op of level.terrain) {
    const m = op.erase ? MAT.AIR : MATERIAL_BY_NAME[op.mat];
    if (m === undefined) throw new Error(`Level ${level.id}: unknown material "${op.mat}"`);
    switch (op.op) {
      case 'rect':
        fillRect(t, op.x, op.y, op.w, op.h, m);
        break;
      case 'ellipse':
        fillEllipse(t, op.cx, op.cy, op.rx, op.ry, m);
        break;
      case 'poly':
        fillPoly(t, op.points, m);
        break;
    }
  }
  t.sealOriginal();
  return t;
}

function fillRect(t: Terrain, x: number, y: number, w: number, h: number, m: number): void {
  for (let yy = Math.max(0, y); yy < Math.min(t.height, y + h); yy++) {
    for (let xx = Math.max(0, x); xx < Math.min(t.width, x + w); xx++) t.set(xx, yy, m);
  }
}

function fillEllipse(t: Terrain, cx: number, cy: number, rx: number, ry: number, m: number): void {
  for (let yy = Math.floor(cy - ry); yy <= Math.ceil(cy + ry); yy++) {
    for (let xx = Math.floor(cx - rx); xx <= Math.ceil(cx + rx); xx++) {
      const dx = (xx + 0.5 - cx) / rx;
      const dy = (yy + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) t.set(xx, yy, m);
    }
  }
}

/** Even-odd scanline fill, sampling pixel centres. */
function fillPoly(t: Terrain, pts: [number, number][], m: number): void {
  if (pts.length < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const xs: number[] = [];
  for (let yy = Math.max(0, Math.floor(minY)); yy <= Math.min(t.height - 1, Math.ceil(maxY)); yy++) {
    const sy = yy + 0.5;
    xs.length = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % pts.length];
      if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) {
        xs.push(x0 + ((sy - y0) / (y1 - y0)) * (x1 - x0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let xx = Math.ceil(xs[i] - 0.5); xx < Math.ceil(xs[i + 1] - 0.5); xx++) t.set(xx, yy, m);
    }
  }
}
