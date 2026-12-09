import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LevelDef, TerrainOp } from '../src/sim/level';
import { fitOp, hitOp, moveOp, opBounds, resizeBox } from '../src/editor/shapes';
import { validateLevel } from '../src/editor/validate';

const poly: TerrainOp = { op: 'poly', mat: 'rock', points: [[0, 0], [100, 0], [0, 50]] };

describe('editor shapes', () => {
  it('hit-tests each shape kind', () => {
    expect(hitOp({ op: 'rect', mat: 'soil', x: 10, y: 10, w: 20, h: 5 }, 15, 12)).toBe(true);
    expect(hitOp({ op: 'rect', mat: 'soil', x: 10, y: 10, w: 20, h: 5 }, 15, 20)).toBe(false);
    expect(hitOp({ op: 'ellipse', mat: 'soil', cx: 0, cy: 0, rx: 10, ry: 5 }, 9, 0)).toBe(true);
    expect(hitOp({ op: 'ellipse', mat: 'soil', cx: 0, cy: 0, rx: 10, ry: 5 }, 8, 4)).toBe(false);
    expect(hitOp(poly, 10, 10)).toBe(true);
    expect(hitOp(poly, 90, 40)).toBe(false);
  });

  it('moves and refits shapes to a box', () => {
    expect(opBounds(moveOp(poly, 5, 7))).toEqual({ x: 5, y: 7, w: 100, h: 50 });
    expect(fitOp(poly, { x: 10, y: 10, w: 50, h: 100 })).toMatchObject({ points: [[10, 10], [60, 10], [10, 110]] });
    expect(fitOp({ op: 'ellipse', mat: 'soil', cx: 0, cy: 0, rx: 1, ry: 1 }, { x: 0, y: 0, w: 40, h: 20 })).toMatchObject({ cx: 20, cy: 10, rx: 20, ry: 10 });
  });

  it('resizes boxes by handle, never below the minimum', () => {
    const b = { x: 0, y: 0, w: 10, h: 10 };
    expect(resizeBox(b, 'se', 20, 30)).toEqual({ x: 0, y: 0, w: 20, h: 30 });
    expect(resizeBox(b, 'nw', 4, -6)).toEqual({ x: 4, y: -6, w: 6, h: 16 });
    expect(resizeBox(b, 'w', 50, 0)).toEqual({ x: 8, y: 0, w: 2, h: 10 });
    expect(resizeBox(b, 'n', 0, 3)).toEqual({ x: 0, y: 3, w: 10, h: 7 });
  });
});

describe('validateLevel', () => {
  const base = (): LevelDef => JSON.parse(readFileSync('levels/forest-01.json', 'utf8'));

  it('passes the bundled levels without errors', () => {
    for (const id of ['01', '02', '03', '04', '05']) {
      const level = JSON.parse(readFileSync(`levels/forest-${id}.json`, 'utf8'));
      expect(validateLevel(level).filter((i) => i.severity === 'error')).toEqual([]);
    }
  });

  it('reports missing pieces and impossible numbers', () => {
    const l = base();
    l.objects = [];
    l.required = l.total + 1;
    l.id = 'Bad Id';
    const msgs = validateLevel(l).map((i) => i.message).join('\n');
    expect(msgs).toMatch(/needs an entrance/);
    expect(msgs).toMatch(/needs an exit/);
    expect(msgs).toMatch(/must be saved but only/);
    expect(msgs).toMatch(/id may only use/);
  });

  it('warns about a floating exit and points at it', () => {
    const l = base();
    const i = l.objects.findIndex((o) => o.type === 'exit');
    const exit = l.objects[i] as { y: number };
    exit.y -= 100;
    const issue = validateLevel(l).find((x) => /not standing on ground/.test(x.message));
    expect(issue?.item).toEqual({ kind: 'object', index: i });
  });
});
