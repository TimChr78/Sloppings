import type { LevelDef, Replay } from './level';

const levelFiles = import.meta.glob<LevelDef>('../../levels/*.json', { eager: true, import: 'default' });

/** Bundled levels, sorted by id. Solution replays (`*.solution.json`) are listed separately. */
export const LEVELS: LevelDef[] = Object.entries(levelFiles)
  .filter(([path]) => !path.endsWith('.solution.json'))
  .map(([, def]) => def)
  .sort((a, b) => a.id.localeCompare(b.id));

export const SOLUTIONS: Record<string, Replay> = Object.fromEntries(
  Object.entries(levelFiles)
    .filter(([path]) => path.endsWith('.solution.json'))
    .map(([, r]) => [(r as unknown as Replay).level, r as unknown as Replay]),
);
