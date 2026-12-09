import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MATERIAL_BY_NAME } from '../src/sim/materials';
import { SKILLS, type LevelDef, type Replay } from '../src/sim/level';
import { runReplay } from '../src/sim/replay';
import { World } from '../src/sim/world';

const dir = join(import.meta.dirname, '..', 'levels');
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.endsWith('.solution.json'));
const load = <T>(f: string): T => JSON.parse(readFileSync(join(dir, f), 'utf8')) as T;

describe.each(files)('%s', (file) => {
  const level = load<LevelDef>(file);

  it('is well formed', () => {
    expect(`${level.id}.json`).toBe(file);
    expect(level.required).toBeLessThanOrEqual(level.total);
    expect(level.releaseRate).toBeGreaterThanOrEqual(1);
    expect(level.releaseRate).toBeLessThanOrEqual(99);
    for (const s of Object.keys(level.skills)) expect(SKILLS).toContain(s);
    for (const op of level.terrain) expect(MATERIAL_BY_NAME[op.mat]).toBeDefined();
    expect(level.objects.some((o) => o.type === 'entrance')).toBe(true);
    expect(level.objects.some((o) => o.type === 'exit')).toBe(true);
  });

  it('is won by its recorded solution', () => {
    const solution = load<Replay>(`${level.id}.solution.json`);
    const world = runReplay(level, solution);
    expect(world.result?.won).toBe(true);
  });

  it('is not won by doing nothing', () => {
    const world = runReplay(level, { version: 1, level: level.id, commands: [] });
    expect(world.result?.won).toBe(false);
  });
});
