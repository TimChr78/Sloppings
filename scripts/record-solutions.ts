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
  // Turn the crowd back from the pond with a blocker, then bash through the wall to the exit.
  'forest-03': (w) => {
    if (w.skills.blocker === 2) {
      const c = w.critters.find((c) => c.state === 'walk' && c.dir === 1 && c.x >= 640 && c.x <= 650);
      if (c) w.assign(c.id, 'blocker');
    } else if (w.skills.basher === 2) {
      const c = w.critters.find((c) => c.state === 'walk' && c.dir === -1 && c.x >= 206 && c.x <= 214);
      if (c) w.assign(c.id, 'basher');
    } else if (w.released === w.level.total && w.critters.every((c) => !c.alive || c.state === 'block')) {
      w.nuke(); // only the blocker is left
    }
  },
  // Mine from the dip under the wall and the fire into the cave (building or bashing over the wall leads into the fire).
  'forest-04': (w) => {
    if (w.skills.miner === 0) return;
    const c = w.critters.find((c) => c.state === 'walk' && c.dir === 1 && c.y === 460 && c.x >= 686 && c.x <= 694);
    if (c) w.assign(c.id, 'miner');
  },
  // Bridge the stream while a blocker holds the crowd, then blow the blocker up to let them over.
  'forest-05': (w) => {
    if (w.skills.builder === 2) {
      const c = w.critters.find((c) => c.state === 'walk' && c.dir === 1 && c.x >= 684 && c.x <= 692);
      if (c) w.assign(c.id, 'builder');
    } else if (w.skills.blocker === 1) {
      const c = w.critters.find((c) => c.state === 'walk' && c.dir === 1 && c.x >= 620 && c.x <= 630);
      if (c) w.assign(c.id, 'blocker');
    } else if (w.skills.bomber === 1) {
      const builder = w.critters.find((c) => c.state === 'build' || c.state === 'shrug');
      const blocker = w.critters.find((c) => c.state === 'block');
      if (!builder && blocker) w.assign(blocker.id, 'bomber');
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
