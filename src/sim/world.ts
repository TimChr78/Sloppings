import * as C from './constants';
import { Critter, type CritterHost, type SimEvent } from './critter';
import { buildTerrain, SKILLS, timeLimitTicks, type Area, type Command, type LevelDef, type LevelObject, type Skill } from './level';
import { Rng } from './rng';
import type { Terrain } from './terrain';

export interface LevelResult {
  won: boolean;
  saved: number;
  required: number;
  total: number;
  timeUp: boolean;
  ticks: number;
}

interface ObjectState {
  def: LevelObject;
  /** Ticks until a trap can fire again. */
  busy: number;
}

/**
 * The whole deterministic game state for one level attempt. Advance it only
 * with step(); change it only through the command methods, which are logged
 * so any attempt can be replayed exactly.
 */
export class World implements CritterHost {
  readonly level: LevelDef;
  readonly terrain: Terrain;
  readonly rng: Rng;
  readonly objects: ObjectState[];
  critters: Critter[] = [];
  skills: Record<Skill, number>;
  releaseRate: number;
  tick = 0;
  released = 0;
  saved = 0;
  nuking = false;
  result: LevelResult | null = null;
  /** Every accepted command, in order. */
  readonly log: Command[] = [];
  /** Events produced since the last drainEvents(). */
  private events: SimEvent[] = [];
  private nextId = 1;
  private releaseCountdown = C.FIRST_RELEASE_TICKS;
  private firstReleaseTick = -1;
  private readonly limitTicks: number;
  private readonly entrances: Extract<LevelObject, { type: 'entrance' }>[];

  constructor(level: LevelDef) {
    this.level = level;
    this.terrain = buildTerrain(level);
    this.rng = new Rng(level.seed ?? 1);
    this.objects = level.objects.map((def) => ({ def, busy: 0 }));
    this.entrances = level.objects.filter((o): o is Extract<LevelObject, { type: 'entrance' }> => o.type === 'entrance');
    if (this.entrances.length === 0) throw new Error(`Level ${level.id} has no entrance`);
    this.skills = Object.fromEntries(SKILLS.map((s) => [s, level.skills[s] ?? 0])) as Record<Skill, number>;
    this.releaseRate = level.releaseRate;
    this.limitTicks = timeLimitTicks(level);
  }

  // ---- queries -------------------------------------------------------------

  get alive(): number {
    let n = 0;
    for (const c of this.critters) if (c.alive) n++;
    return n;
  }

  /** Remaining time in ticks; the clock starts with the first release. */
  get timeLeftTicks(): number {
    if (this.firstReleaseTick < 0) return this.limitTicks;
    return Math.max(0, this.limitTicks - (this.tick - this.firstReleaseTick));
  }

  critter(id: number): Critter | undefined {
    return this.critters.find((c) => c.id === id);
  }

  /**
   * The critter under a level-space point, preferring ones the skill can be
   * given to and then the nearest. For UI picking only.
   * `slop`: how far (sim px) outside a critter's body a point still picks it; touch input passes more.
   */
  pick(x: number, y: number, skill?: Skill, slop = 6, opts?: { preferWalkers?: boolean; dir?: 1 | -1 }): Critter | null {
    let best: Critter | null = null;
    let bestScore = Infinity;
    for (const c of this.critters) {
      if (!c.alive) continue;
      const dx = Math.abs(c.x - x);
      const midY = c.y - (C.BODY_H >> 1);
      const dy = Math.abs(midY - y);
      if (dx > C.BODY_HALF_W + slop || dy > (C.BODY_H >> 1) + slop) continue;
      let score = dx * dx + dy * dy;
      if (skill && !c.canAssign(skill)) score += 10_000;
      if (opts?.dir && c.dir !== opts.dir) score += 5_000;
      if (opts?.preferWalkers && c.state !== 'walk') score += 2_000;
      else if (c.state !== 'walk') score += 18;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  // ---- commands --------------------------------------------------------------

  /** Applies a command; returns whether it was accepted. Accepted ones are logged with the current tick. */
  apply(cmd: Command): boolean {
    if (this.result) return false;
    let ok = false;
    switch (cmd.type) {
      case 'assign': {
        const c = this.critter(cmd.critter);
        ok = !!c && this.skills[cmd.skill] > 0 && c.assign(cmd.skill);
        if (ok) this.skills[cmd.skill]--;
        if (c) this.emit({ type: 'sound', name: ok ? 'assign' : 'reject', x: c.x, y: c.y });
        break;
      }
      case 'rate': {
        const v = Math.max(this.level.releaseRate, Math.min(99, Math.round(cmd.value)));
        ok = v !== this.releaseRate;
        this.releaseRate = v;
        break;
      }
      case 'nuke':
        ok = !this.nuking;
        this.nuking = true;
        break;
    }
    if (ok) this.log.push({ ...cmd, tick: this.tick });
    return ok;
  }

  assign(critter: number, skill: Skill): boolean {
    return this.apply({ tick: this.tick, type: 'assign', critter, skill });
  }

  setReleaseRate(value: number): boolean {
    return this.apply({ tick: this.tick, type: 'rate', value });
  }

  nuke(): boolean {
    return this.apply({ tick: this.tick, type: 'nuke' });
  }

  // ---- simulation ------------------------------------------------------------

  step(): void {
    if (this.result) return;
    this.tick++;

    if (!this.nuking && this.released < this.level.total) {
      if (--this.releaseCountdown <= 0) {
        this.release();
        this.releaseCountdown = C.releaseInterval(this.releaseRate);
      }
    }

    if (this.nuking) {
      // Arm one critter per tick, in release order.
      for (const c of this.critters) {
        if (c.alive && c.fuse === 0 && c.state !== 'ohno' && c.state !== 'exiting' && !isDying(c)) {
          c.arm(C.BOMB_FUSE_TICKS);
          break;
        }
      }
    }

    for (const o of this.objects) if (o.busy > 0) o.busy--;
    for (const c of this.critters) if (c.alive) c.step(this);

    const timeUp = this.firstReleaseTick >= 0 && this.timeLeftTicks === 0;
    const allOut = this.nuking || this.released >= this.level.total;
    if (timeUp || (allOut && this.alive === 0)) {
      this.result = {
        won: !timeUp && this.saved >= this.level.required,
        saved: this.saved,
        required: this.level.required,
        total: this.level.total,
        timeUp,
        ticks: this.tick,
      };
    }
  }

  emit(e: SimEvent): void {
    this.events.push(e);
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  touchObjects(c: Critter): boolean {
    const feetY = c.y - 1;
    const midY = c.y - (C.BODY_H >> 1);
    for (let i = 0; i < this.objects.length; i++) {
      const o = this.objects[i];
      const d = o.def;
      if (d.type === 'entrance') continue;
      switch (d.type) {
        case 'exit':
          if ((c.state === 'walk' || c.state === 'fall' || c.state === 'float') && inside(d, c.x, feetY)) {
            c.fuse = 0;
            c.setState('exiting');
            this.saved++;
            this.emit({ type: 'sound', name: 'saved', x: c.x, y: c.y });
            return true;
          }
          break;
        case 'water':
          if (inside(d, c.x, feetY)) {
            c.die('drown', this);
            return true;
          }
          break;
        case 'fire':
          if (inside(d, c.x, feetY) || inside(d, c.x, midY)) {
            c.die('burn', this);
            return true;
          }
          break;
        case 'trap':
          if (o.busy === 0 && c.state === 'walk' && inside(d, c.x, feetY)) {
            o.busy = Math.round((d.cooldown ?? 2) * C.TICK_RATE);
            c.die('dead', this);
            this.emit({ type: 'trap', object: i });
            this.emit({ type: 'sound', name: 'trap', x: c.x, y: c.y });
            return true;
          }
          break;
      }
    }
    return false;
  }

  private release(): void {
    const e = this.entrances[this.released % this.entrances.length];
    const c = new Critter(this.nextId++, e.x, e.y, e.dir ?? 1);
    this.critters.push(c);
    this.released++;
    if (this.firstReleaseTick < 0) this.firstReleaseTick = this.tick;
    this.emit({ type: 'sound', name: 'release', x: e.x, y: e.y });
  }

  /** Stable hash of the full game state, for determinism checks. */
  hash(): number {
    let h = 0x811c9dc5;
    const mix = (v: number) => {
      h ^= v & 0xffff;
      h = Math.imul(h, 0x01000193);
      h ^= v >>> 16;
      h = Math.imul(h, 0x01000193);
    };
    const m = this.terrain.mat;
    for (let i = 0; i < m.length; i++) {
      if (m[i] !== 0) {
        mix(i);
        mix(m[i]);
      }
    }
    for (const c of this.critters) {
      mix(c.id);
      mix(c.x);
      mix(c.y);
      mix(c.dir);
      mix(c.age);
      mix(c.fuse);
      mix(STATE_CODE[c.state] ?? 0);
    }
    mix(this.tick);
    mix(this.saved);
    mix(this.released);
    return h >>> 0;
  }
}

const STATE_CODE: Record<string, number> = Object.fromEntries(
  ['walk', 'fall', 'float', 'climb', 'hoist', 'block', 'build', 'shrug', 'bash', 'mine', 'dig', 'ohno', 'splat', 'drown', 'burn', 'exiting', 'dead'].map(
    (s, i) => [s, i + 1],
  ),
);

function isDying(c: Critter): boolean {
  return c.state === 'splat' || c.state === 'drown' || c.state === 'burn';
}

function inside(a: Area, x: number, y: number): boolean {
  return x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h;
}
