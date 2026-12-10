import { describe, expect, it } from 'vitest';
import { SoundEngine, type UiSound } from '../src/audio/sound-engine';
import type { LevelDef } from '../src/sim/level';
import { World } from '../src/sim/world';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

const TEST_LEVEL: LevelDef = {
  id: 'pick-test',
  name: 'Pick Test',
  world: 'forest',
  tier: 'sprout',
  width: 400,
  height: 200,
  total: 4,
  required: 1,
  releaseRate: 99,
  timeLimit: 120,
  skills: { digger: 2, climber: 2, floater: 2, builder: 2 },
  terrain: [{ op: 'rect', mat: 'soil', x: 0, y: 150, w: 400, h: 50 }],
  objects: [
    { type: 'entrance', x: 100, y: 60 },
    { type: 'exit', x: 350, y: 122, w: 24, h: 28 },
  ],
};

describe('SoundEngine', () => {
  it('persists mute state and safely handles all events without AudioContext', () => {
    const store = memoryStorage();
    const s1 = new SoundEngine(store);
    expect(s1.isMuted).toBe(false);
    expect(s1.toggleMuted()).toBe(true);
    expect(s1.isMuted).toBe(true);

    const s2 = new SoundEngine(store);
    expect(s2.isMuted).toBe(true);
    s2.setMuted(false);
    expect(s2.isMuted).toBe(false);

    // Must never throw in headless Node (no AudioContext).
    s2.unlock();
    s2.setAmbienceActive(true);
    s2.playEvent({ type: 'carve', x: 50, y: 50, dir: 1, amount: 40 }, -0.5, false);
    s2.playEvent({ type: 'carve', x: 50, y: 50, dir: 1, amount: 40 }, 0.5, true);
    s2.playEvent({ type: 'explode', x: 50, y: 50, r: 22 }, 0);
    s2.playEvent({ type: 'trap', object: 0 }, 0);
    for (const name of ['assign', 'reject', 'release', 'saved', 'splat', 'drown', 'burn', 'ohno', 'plank', 'planks-low', 'fell-out', 'float', 'shrug'] as const) {
      s2.playEvent({ type: 'sound', name, x: 50, y: 50 }, 0);
    }
    const uiSounds: UiSound[] = ['click', 'skill', 'pause', 'resume', 'speed', 'nuke-arm', 'nuke-go', 'win', 'lose'];
    for (const u of uiSounds) s2.playUi(u);
    s2.destroy();
  });
});

describe('World.pick targeting filters & cosmetic sound events', () => {
  it('filters overlapping critters by facing direction and walker preference', () => {
    const w = new World(TEST_LEVEL);
    // Advance until at least 2 critters are walking on the ground.
    while (w.critters.filter((c) => c.state === 'walk').length < 2 && w.tick < 400) {
      w.step();
    }
    const [a, b] = w.critters;
    // Place them at the exact same spot, opposite directions, one digging and one walking.
    a.x = b.x = 120;
    a.y = b.y = 150;
    a.dir = 1;
    b.dir = -1;
    a.state = 'dig';
    b.state = 'walk';

    // Direction filter picks the matching critter even if both are at identical coordinates.
    expect(w.pick(120, 140, 'climber', 6, { dir: 1 })).toBe(a);
    expect(w.pick(120, 140, 'climber', 6, { dir: -1 })).toBe(b);

    // preferWalkers picks the walker over the digger.
    b.dir = 1;
    expect(w.pick(120, 140, 'climber', 6, { preferWalkers: true })).toBe(b);
  });

  it('emits float sound event when a floater opens its umbrella', () => {
    const w = new World(TEST_LEVEL);
    while (w.critters.length === 0) w.step();
    const c = w.critters[0];
    expect(w.apply({ tick: w.tick, type: 'assign', critter: c.id, skill: 'floater' })).toBe(true);
    let sawFloat = false;
    for (let i = 0; i < 60 && !sawFloat; i++) {
      w.step();
      for (const e of w.drainEvents()) {
        if (e.type === 'sound' && e.name === 'float') sawFloat = true;
      }
    }
    expect(sawFloat).toBe(true);
  });
});
