import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LevelDef, Replay } from '../src/sim/level';
import { formatSolution, verify } from '../src/editor/verify';

const level = (): LevelDef => JSON.parse(readFileSync('levels/forest-01.json', 'utf8'));
const solution: Replay = JSON.parse(readFileSync('levels/forest-01.solution.json', 'utf8'));

describe('verify', () => {
  it('passes the recorded solution', () => {
    expect(verify(level(), solution)).toMatchObject({ status: 'won' });
  });

  it('notices when an edit breaks the solution', () => {
    const l = level();
    l.required = l.total; // forest-01's solution saves all 10, so raise the bar past what it can do…
    l.total = 9;
    l.required = 9;
    expect(verify(l, solution).status).toBe('won');
    l.skills = {}; // …or take away the skills it uses
    expect(verify(l, solution)).toMatchObject({ status: 'lost' });
  });

  it('follows a renamed level, and reports a level that cannot run', () => {
    const l = level();
    l.id = 'renamed';
    expect(verify(l, solution).status).toBe('won');
    l.objects = l.objects.filter((o) => o.type !== 'entrance');
    expect(verify(l, solution).status).toBe('error');
    expect(verify(l, null).status).toBe('none');
  });

  it('writes solution files like record-solutions does', () => {
    expect(formatSolution(solution, 'forest-01')).toBe(readFileSync('levels/forest-01.solution.json', 'utf8'));
  });
});
