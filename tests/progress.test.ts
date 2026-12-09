import { describe, expect, it } from 'vitest';
import { Progress, type KeyValueStore } from '../src/sim/progress';

function memory(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const ORDER = ['a', 'b', 'c'];

describe('Progress', () => {
  it('opens only the first level at the start', () => {
    const p = new Progress(ORDER, memory());
    expect(ORDER.map((id) => p.unlocked(id))).toEqual([true, false, false]);
    expect(p.resume()).toBe('a');
  });

  it('opens the next level on a win, not on a loss', () => {
    const p = new Progress(ORDER, memory());
    p.record('a', 3, false);
    expect(p.unlocked('b')).toBe(false);
    p.record('a', 8, true);
    expect(p.unlocked('b')).toBe(true);
    expect(p.unlocked('c')).toBe(false);
    expect(p.resume()).toBe('b');
  });

  it('keeps the best result and a win once earned', () => {
    const p = new Progress(ORDER, memory());
    expect(p.record('a', 8, true)).toBe(true);
    expect(p.record('a', 5, false)).toBe(false);
    expect(p.get('a')).toEqual({ best: 8, won: true });
    expect(p.record('a', 9, true)).toBe(true);
    expect(p.get('a')?.best).toBe(9);
  });

  it('survives a reload, and broken or missing storage', () => {
    const store = memory();
    new Progress(ORDER, store).record('a', 8, true);
    expect(new Progress(ORDER, store).unlocked('b')).toBe(true);
    store.data.set([...store.data.keys()][0], '{not json');
    expect(new Progress(ORDER, store).unlocked('b')).toBe(false);
    const none = new Progress(ORDER, null);
    none.record('a', 1, true);
    expect(none.unlocked('b')).toBe(true);
  });

  it('knows the next level and resumes at the start once all are won', () => {
    const p = new Progress(ORDER, memory());
    expect(p.next('a')).toBe('b');
    expect(p.next('c')).toBeNull();
    for (const id of ORDER) p.record(id, 1, true);
    expect(p.resume()).toBe('a');
  });
});
