import { MATERIAL_BY_NAME } from '../sim/materials';
import { buildTerrain, type LevelDef } from '../sim/level';
import type { Selection } from './shapes';

export interface Issue {
  severity: 'error' | 'warning';
  message: string;
  /** The item the issue is about, so the editor can select it. */
  item?: Selection;
}

/** Level ids become file names: lower case, digits and dashes. */
export const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Problems that would stop the level loading or make it unwinnable (errors), and
 * likely mistakes (warnings). `decorNames`: the world's decorations, if known.
 */
export function validateLevel(level: LevelDef, decorNames?: readonly string[]): Issue[] {
  const out: Issue[] = [];
  const err = (message: string, item?: Selection) => out.push({ severity: 'error', message, item });
  const warn = (message: string, item?: Selection) => out.push({ severity: 'warning', message, item });

  if (!ID_PATTERN.test(level.id)) err('The id may only use lower-case letters, digits and dashes (it becomes the file name).');
  if (!level.name.trim()) err('The level needs a name.');
  if (level.width < 64 || level.height < 64) err('The level must be at least 64×64.');
  if (level.total < 1) err('At least one critter must be released.');
  if (level.required < 1) err('At least one critter must need saving.');
  if (level.required > level.total) err(`${level.required} must be saved but only ${level.total} are released.`);
  if (level.releaseRate < 1 || level.releaseRate > 99) err('The release rate must be 1–99.');
  if (level.timeLimit <= 0) err('The time limit must be positive.');

  level.terrain.forEach((op, i) => {
    if (!op.erase && MATERIAL_BY_NAME[op.mat] === undefined) err(`Shape ${i + 1}: unknown material "${op.mat}".`, { kind: 'op', index: i });
    if (op.op === 'poly' && op.points.length < 3) err(`Shape ${i + 1}: a polygon needs 3 points.`, { kind: 'op', index: i });
  });

  const entrances = level.objects.filter((o) => o.type === 'entrance').length;
  const exits = level.objects.filter((o) => o.type === 'exit').length;
  if (!entrances) err('The level needs an entrance.');
  if (!exits) err('The level needs an exit.');

  let terrain: ReturnType<typeof buildTerrain> | null = null;
  try {
    terrain = buildTerrain(level);
  } catch {
    // Reported above (unknown material).
  }
  const solid = (x: number, y: number) => !!terrain && terrain.isSolid(Math.round(x), Math.round(y));
  level.objects.forEach((o, i) => {
    const item: Selection = { kind: 'object', index: i };
    const name = o.type[0].toUpperCase() + o.type.slice(1);
    if (o.type === 'entrance') {
      if (o.x < 0 || o.y < 0 || o.x >= level.width || o.y >= level.height) err('The entrance is outside the level.', item);
      else if (solid(o.x, o.y - 12)) warn('The entrance is inside the terrain: critters would spawn stuck.', item);
      return;
    }
    if (o.w <= 0 || o.h <= 0) err(`${name} ${i + 1} has no size.`, item);
    if (o.x < 0 || o.y < 0 || o.x + o.w > level.width || o.y + o.h > level.height) warn(`${name} reaches outside the level.`, item);
    if (o.type === 'exit' || o.type === 'trap') {
      const cx = o.x + o.w / 2;
      let ground = false;
      for (let dy = -2; dy <= 4 && !ground; dy++) ground = solid(cx, o.y + o.h + dy);
      if (!ground) warn(`${name} is not standing on ground.`, item);
    }
  });

  if (decorNames) {
    (level.decor ?? []).forEach((d, i) => {
      if (!decorNames.includes(d.name)) warn(`Decoration "${d.name}" doesn't exist in this world.`, { kind: 'decor', index: i });
    });
  }
  return out;
}
