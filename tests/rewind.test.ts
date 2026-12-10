import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LevelDef, Replay } from '../src/sim/level';
import { makeReplay, replayToTick, runReplay } from '../src/sim/replay';
import { World } from '../src/sim/world';

describe('replayToTick (deterministic rewind)', () => {
  const level = JSON.parse(readFileSync('levels/forest-01.json', 'utf8')) as LevelDef;
  const solution = JSON.parse(readFileSync('levels/forest-01.solution.json', 'utf8')) as Replay;

  it('reconstructs exact world state before a later command and strips undone commands', () => {
    const firstCmdTick = solution.commands[0].tick;
    // Run forward past the first command, then rewind to 10 ticks before it.
    const forward = new World(level);
    while (forward.tick < firstCmdTick + 80) {
      for (const cmd of solution.commands) {
        if (cmd.tick === forward.tick) forward.apply(cmd);
      }
      forward.step();
    }
    expect(forward.log.length).toBeGreaterThanOrEqual(1);
    expect(forward.skills.digger).toBeLessThan(level.skills.digger ?? 0);

    const targetTick = Math.max(0, firstCmdTick - 10);
    const rewound = replayToTick(level, forward.log, targetTick);
    expect(rewound.tick).toBe(targetTick);
    expect(rewound.log.length).toBe(0);
    expect(rewound.skills.digger).toBe(level.skills.digger);
  });

  it('reproduces identical simulation state when continuing after a rewind', () => {
    const midTick = solution.commands[0].tick + 60;
    const rewound = replayToTick(level, solution.commands, midTick);
    // Continue playing the rest of the solution from the rewound world.
    const remaining = solution.commands.filter((c) => c.tick >= midTick);
    let i = 0;
    while (!rewound.result && rewound.tick < 20_000) {
      while (i < remaining.length && remaining[i].tick <= rewound.tick) {
        rewound.apply(remaining[i]);
        i++;
      }
      rewound.step();
    }
    const direct = runReplay(level, solution);
    expect(rewound.result).toEqual(direct.result);
    expect(makeReplay(level, rewound.log)).toEqual(makeReplay(level, direct.log));
  });

  it('clamps negative target ticks cleanly to tick 0', () => {
    const rewound = replayToTick(level, solution.commands, -100);
    expect(rewound.tick).toBe(0);
    expect(rewound.released).toBe(0);
    expect(rewound.log.length).toBe(0);
  });
});
