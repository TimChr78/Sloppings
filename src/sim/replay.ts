import type { Command, LevelDef, Replay } from './level';
import { World } from './world';

/** Safety cap: no level runs longer than this many ticks. */
const MAX_TICKS = 40 * 60 * 30;

/**
 * Runs a level from scratch, feeding the replay's commands at their ticks,
 * until the level ends. Commands are applied before the step that follows
 * their recorded tick, exactly as live input is.
 */
export function runReplay(level: LevelDef, replay: Replay, onTick?: (w: World) => void): World {
  if (replay.level !== level.id) throw new Error(`Replay is for ${replay.level}, not ${level.id}`);
  const world = new World(level);
  const cmds = [...replay.commands].sort((a, b) => a.tick - b.tick);
  let i = 0;
  while (!world.result && world.tick < MAX_TICKS) {
    while (i < cmds.length && cmds[i].tick <= world.tick) {
      world.apply(cmds[i]);
      i++;
    }
    world.step();
    world.drainEvents();
    onTick?.(world);
  }
  return world;
}

export function makeReplay(level: LevelDef, commands: readonly Command[]): Replay {
  return { version: 1, level: level.id, commands: commands.map((c) => ({ ...c })) };
}

/**
 * Deterministically reconstructs a World at `targetTick` by replaying all commands
 * whose tick is strictly before `targetTick` (so commands applied *at* `targetTick`
 * are also undone when stepping back).
 */
export function replayToTick(level: LevelDef, commands: readonly Command[], targetTick: number): World {
  const goal = Math.max(0, Math.floor(targetTick));
  const world = new World(level);
  const cmds = [...commands].filter((c) => c.tick < goal).sort((a, b) => a.tick - b.tick);
  let i = 0;
  while (!world.result && world.tick < goal) {
    while (i < cmds.length && cmds[i].tick <= world.tick) {
      world.apply(cmds[i]);
      i++;
    }
    world.step();
    world.drainEvents();
  }
  return world;
}
