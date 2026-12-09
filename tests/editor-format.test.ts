import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatLevel } from '../src/editor/format';

describe('formatLevel', () => {
  const files = readdirSync('levels').filter((f) => f.endsWith('.json') && !f.endsWith('.solution.json'));
  it.each(files)('writes %s back unchanged', (f) => {
    const text = readFileSync(`levels/${f}`, 'utf8');
    expect(formatLevel(JSON.parse(text))).toBe(text);
  });
});
