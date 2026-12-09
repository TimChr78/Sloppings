/**
 * Records reference solutions for levels by playing scripted policies, and
 * writes them to levels/<id>.solution.json. A policy inspects the world each
 * tick and issues commands, exactly as a player would.
 *
 *   npm run solutions            # all levels with a policy
 *   npm run solutions forest-02  # one level
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LevelDef } from '../src/sim/level';
import { makeReplay, runReplay } from '../src/sim/replay';
import { World } from '../src/sim/world';

type Policy = (w: World) => void;

const POLICIES: Record<string, Policy> = {
  // Dig through the soil shelf once the first critter is in the middle of it.
  'forest-01': (w) => {
    if (w.skills.digger === 0) return;
    const c = w.critters.find((c) => c.state === 'walk' && c.y === 380 && c.x >= 340 && c.x <= 360);
    if (c) w.assign(c.id, 'digger');
  },
  // Bash through the wall, then build up onto the soil ledge.
  'forest-02': (w) => {
    if (w.skills.basher > 0) {
      const c = w.critters.find((c) => c.state === 'walk' && c.dir === 1 && c.x >= 770 && c.x < 790);
      if (c) w.assign(c.id, 'basher');
    } else if (w.skills.builder > 0) {
      const c = w.critters.find((c) => c.state === 'walk' && c.dir === 1 && c.x >= 1240 && c.x < 1250);
      if (c) w.assign(c.id, 'builder');
    }
  },
};

const root = join(import.meta.dirname, '..', 'levels');
const only = process.argv[2];
let failed = false;
for (const [id, policy] of Object.entries(POLICIES)) {
  if (only && id !== only) continue;
  const level = JSON.parse(readFileSync(join(root, `${id}.json`), 'utf8')) as LevelDef;
  const world = new World(level);
  while (!world.result) {
    policy(world);
    world.step();
    world.drainEvents();
  }
  const replay = makeReplay(level, world.log);
  // Verify the recording replays to the same state before saving it.
  const check = runReplay(level, replay);
  const same = check.hash() === world.hash();
  const r = world.result;
  console.log(`${id}: ${r.won ? 'WON' : 'LOST'} saved ${r.saved}/${r.total} (need ${r.required}) in ${r.ticks} ticks, ${replay.commands.length} commands, replay ${same ? 'identical' : 'DIVERGED'}`);
  if (!r.won || !same) {
    failed = true;
    continue;
  }
  writeFileSync(join(root, `${id}.solution.json`), JSON.stringify(replay, null, 2) + '\n');
}
process.exit(failed ? 1 : 0);
