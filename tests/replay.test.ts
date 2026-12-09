import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LevelDef, Replay } from '../src/sim/level';
import { makeReplay, runReplay } from '../src/sim/replay';
import { World } from '../src/sim/world';

const level = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'levels', 'forest-02.json'), 'utf8')) as LevelDef;

/** Plays the level with some input mid-run, as a player would. */
function playLive(): World {
  const w = new World(level);
  while (!w.result) {
    if (w.tick === 300) w.setReleaseRate(80);
    if (w.tick % 97 === 0) {
      const c = w.critters.find((c) => c.state === 'walk');
      if (c) w.assign(c.id, w.skills.basher > 0 ? 'basher' : 'builder');
    }
    if (w.tick === 1500) w.nuke();
    w.step();
    w.drainEvents();
  }
  return w;
}

describe('determinism and replays', () => {
  it('the same inputs always give the same game', () => {
    expect(playLive().hash()).toBe(playLive().hash());
  });

  it('a recorded log replays to an identical final state', () => {
    const live = playLive();
    const replay: Replay = JSON.parse(JSON.stringify(makeReplay(level, live.log)));
    const replayed = runReplay(level, replay);
    expect(replayed.tick).toBe(live.tick);
    expect(replayed.hash()).toBe(live.hash());
    expect(replayed.result).toEqual(live.result);
  });

  it('rejected commands are not logged', () => {
    const w = new World(level);
    expect(w.assign(999, 'basher')).toBe(false);
    expect(w.setReleaseRate(1)).toBe(false); // below the level minimum: clamped, unchanged
    expect(w.log).toHaveLength(0);
  });
});
