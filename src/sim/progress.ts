/** What the player has done on one level. */
export interface LevelRecord {
  /** Most critters saved in one attempt. */
  best: number;
  won: boolean;
}

/** The part of `Storage` progress needs, so tests can pass a plain object. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = 'critter-explorer.progress.v1';

/**
 * Saved progress: the best result per level, and which levels are open. A level
 * opens once the one before it is won; the first is always open.
 */
export class Progress {
  private records: Record<string, LevelRecord> = {};

  constructor(
    private readonly order: string[],
    private readonly store: KeyValueStore | null,
  ) {
    try {
      const raw = store?.getItem(KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') this.records = parsed as Record<string, LevelRecord>;
    } catch {
      // Unreadable or blocked storage: start fresh, play still works.
    }
  }

  get(id: string): LevelRecord | null {
    return this.records[id] ?? null;
  }

  /** Records an attempt. Returns true if it beat the previous best (or is the first). */
  record(id: string, saved: number, won: boolean): boolean {
    const prev = this.records[id];
    const better = !prev || saved > prev.best;
    this.records[id] = { best: Math.max(saved, prev?.best ?? 0), won: won || (prev?.won ?? false) };
    try {
      this.store?.setItem(KEY, JSON.stringify(this.records));
    } catch {
      // Storage full or blocked: keep the progress for this session.
    }
    return better;
  }

  unlocked(id: string): boolean {
    const i = this.order.indexOf(id);
    if (i <= 0) return true;
    return !!this.records[this.order[i - 1]]?.won || !!this.records[id];
  }

  /** The level after `id`, or null at the end. */
  next(id: string): string | null {
    const i = this.order.indexOf(id);
    return i >= 0 && i + 1 < this.order.length ? this.order[i + 1] : null;
  }

  /** Where to send a returning player: the first open level not yet won, else the first. */
  resume(): string {
    return this.order.find((id) => this.unlocked(id) && !this.records[id]?.won) ?? this.order[0];
  }
}
