import type { LevelDef } from '../sim/level';

/** One value on one line, spaced like the hand-written levels: `{ "x": 1, "points": [[1, 2]] }`. */
function inline(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(inline).join(', ')}]`;
  if (v && typeof v === 'object') {
    const entries = Object.entries(v).filter(([, x]) => x !== undefined);
    return entries.length ? `{ ${entries.map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(', ')} }` : '{}';
  }
  return JSON.stringify(v);
}

/**
 * A level as JSON in the repo's style: one top-level key per line, and lists of
 * objects (terrain, objects, decor) with one entry per line, so diffs stay readable.
 */
export function formatLevel(level: LevelDef): string {
  const lines = Object.entries(level)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => {
      const key = JSON.stringify(k);
      if (Array.isArray(v) && v.length && v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
        return `  ${key}: [\n${v.map((x) => `    ${inline(x)}`).join(',\n')}\n  ]`;
      }
      return `  ${key}: ${inline(v)}`;
    });
  return `{\n${lines.join(',\n')}\n}\n`;
}
