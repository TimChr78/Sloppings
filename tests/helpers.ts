import { BODY_H } from '../src/sim/constants';
import { Critter } from '../src/sim/critter';
import type { LevelDef, LevelObject, TerrainOp } from '../src/sim/level';
import { World } from '../src/sim/world';

export function rect(x: number, y: number, w: number, h: number, mat = 'soil'): TerrainOp {
  return { op: 'rect', mat, x, y, w, h };
}

/** A world with no automatic releases; place critters with `drop`. */
export function makeWorld(opts: {
  terrain: TerrainOp[];
  objects?: LevelObject[];
  width?: number;
  height?: number;
  skills?: LevelDef['skills'];
}): World {
  const level: LevelDef = {
    id: 'test',
    name: 'Test',
    world: 'test',
    tier: 'test',
    width: opts.width ?? 600,
    height: opts.height ?? 300,
    total: 0,
    required: 0,
    releaseRate: 50,
    timeLimit: 600,
    skills: opts.skills ?? {
      climber: 99,
      floater: 99,
      bomber: 99,
      blocker: 99,
      builder: 99,
      basher: 99,
      miner: 99,
      digger: 99,
    },
    terrain: opts.terrain,
    objects: [{ type: 'entrance', x: 10, y: 10 }, ...(opts.objects ?? [])],
  };
  // total 0: nothing is released automatically; the level ends when every hand-placed critter is gone.
  return new World(level);
}

let nextTestId = 10_000;

/** Adds a critter standing (state walk) or falling at (x, y = feet). */
export function drop(w: World, x: number, y: number, dir: 1 | -1 = 1, state: 'walk' | 'fall' = 'walk'): Critter {
  const c = new Critter(nextTestId++, x, y, dir);
  c.state = state;
  w.critters.push(c);
  return c;
}

export function run(w: World, ticks: number): void {
  for (let i = 0; i < ticks && !w.result; i++) w.step();
}

export const H = BODY_H;
