import * as C from './constants';
import type { Skill } from './level';
import { MAT } from './materials';
import type { Terrain } from './terrain';

export type CritterState =
  | 'walk'
  | 'fall'
  | 'float'
  | 'climb'
  | 'hoist'
  | 'block'
  | 'build'
  | 'shrug'
  | 'bash'
  | 'mine'
  | 'dig'
  | 'ohno'
  | 'splat'
  | 'drown'
  | 'burn'
  | 'exiting'
  | 'dead';

export type SoundName =
  | 'assign'
  | 'reject'
  | 'release'
  | 'saved'
  | 'splat'
  | 'drown'
  | 'burn'
  | 'explode'
  | 'ohno'
  | 'plank'
  | 'planks-low'
  | 'trap'
  | 'fell-out'
  | 'dig'
  | 'bash'
  | 'float'
  | 'shrug';

/** Effects the simulation reports to the renderer and audio. Never read back by the simulation. */
export type SimEvent =
  | { type: 'sound'; name: SoundName; x: number; y: number }
  | { type: 'carve'; x: number; y: number; dir: number; amount: number }
  | { type: 'explode'; x: number; y: number; r: number }
  | { type: 'trap'; object: number };

/** What a critter can see of the world during its step. */
export interface CritterHost {
  readonly terrain: Terrain;
  readonly critters: readonly Critter[];
  emit(e: SimEvent): void;
  /** Returns true if the critter was consumed by an object (exit, hazard, trap). */
  touchObjects(c: Critter): boolean;
}

const GROUNDED: ReadonlySet<CritterState> = new Set(['walk', 'build', 'bash', 'mine', 'dig', 'shrug']);
const DOOMED: ReadonlySet<CritterState> = new Set(['ohno', 'splat', 'drown', 'burn', 'exiting', 'dead']);
const FALLING: ReadonlySet<CritterState> = new Set(['fall', 'float']);

export class Critter {
  x: number;
  y: number;
  dir: 1 | -1;
  state: CritterState = 'fall';
  /** Ticks spent in the current state. */
  age = 0;
  fallStartY: number;
  climber = false;
  floater = false;
  /** Ticks until the bomb goes off; 0 means no bomb. */
  fuse = 0;
  planks = 0;
  /** Position at the start of the last tick (render interpolation only). */
  prevX: number;
  prevY: number;

  constructor(
    readonly id: number,
    x: number,
    y: number,
    dir: 1 | -1,
  ) {
    this.x = x;
    this.y = y;
    this.dir = dir;
    this.fallStartY = y;
    this.prevX = x;
    this.prevY = y;
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  /** Whether a skill can be given to this critter right now. */
  canAssign(skill: Skill): boolean {
    if (DOOMED.has(this.state)) return false;
    switch (skill) {
      case 'climber':
        return !this.climber;
      case 'floater':
        return !this.floater;
      case 'bomber':
        return this.fuse === 0;
      case 'blocker':
        return GROUNDED.has(this.state);
      case 'builder':
        return GROUNDED.has(this.state) && this.state !== 'build';
      case 'basher':
        return GROUNDED.has(this.state) && this.state !== 'bash';
      case 'miner':
        return GROUNDED.has(this.state) && this.state !== 'mine';
      case 'digger':
        return GROUNDED.has(this.state) && this.state !== 'dig';
    }
  }

  assign(skill: Skill): boolean {
    if (!this.canAssign(skill)) return false;
    switch (skill) {
      case 'climber':
        this.climber = true;
        break;
      case 'floater':
        this.floater = true;
        break;
      case 'bomber':
        this.fuse = C.BOMB_FUSE_TICKS;
        break;
      case 'blocker':
        this.setState('block');
        break;
      case 'builder':
        this.planks = 0;
        this.setState('build');
        break;
      case 'basher':
        this.setState('bash');
        break;
      case 'miner':
        this.setState('mine');
        break;
      case 'digger':
        this.setState('dig');
        break;
    }
    return true;
  }

  /** Arms the bomb (used by the nuke). */
  arm(fuse: number): void {
    if (this.fuse === 0 && !DOOMED.has(this.state)) this.fuse = fuse;
  }

  setState(s: CritterState): void {
    if (this.state === s) return;
    this.state = s;
    this.age = 0;
  }

  die(state: 'splat' | 'drown' | 'burn' | 'dead', host: CritterHost): void {
    this.fuse = 0;
    this.setState(state);
    if (state !== 'dead') host.emit({ type: 'sound', name: state, x: this.x, y: this.y });
  }

  step(host: CritterHost): void {
    this.prevX = this.x;
    this.prevY = this.y;
    this.age++;
    const t = host.terrain;

    if (this.fuse > 0 && !DOOMED.has(this.state)) {
      this.fuse--;
      if (this.fuse === 0) {
        this.setState('ohno');
        host.emit({ type: 'sound', name: 'ohno', x: this.x, y: this.y });
      }
    }

    switch (this.state) {
      case 'dead':
        return;
      case 'ohno':
        // Stands still (or drops) while panicking, then explodes.
        if (!t.isSolid(this.x, this.y)) this.fallBy(t, C.FALL_SPEED);
        if (this.age >= C.OH_NO_TICKS) this.explode(host);
        return;
      case 'splat':
      case 'drown':
      case 'burn':
        if (this.age >= C.DEATH_TICKS) this.state = 'dead';
        return;
      case 'exiting':
        if (this.age >= C.EXIT_TICKS) this.state = 'dead';
        return;
      case 'shrug':
        if (this.age >= C.SHRUG_TICKS) this.setState('walk');
        return;
      case 'hoist':
        if (this.age >= C.HOIST_TICKS) {
          this.x += this.dir;
          this.setState('walk');
        }
        return;
      default:
        break;
    }

    if (host.touchObjects(this)) return;

    switch (this.state) {
      case 'fall':
      case 'float':
        this.stepFall(host);
        break;
      case 'walk':
        this.stepWalk(host);
        break;
      case 'climb':
        this.stepClimb(t);
        break;
      case 'block':
        if (!t.isSolid(this.x, this.y)) this.startFall();
        break;
      case 'build':
        this.stepBuild(host);
        break;
      case 'bash':
        this.stepBash(host);
        break;
      case 'mine':
        this.stepMine(host);
        break;
      case 'dig':
        this.stepDig(host);
        break;
      default:
        break;
    }

    if (FALLING.has(this.state) && this.y > t.height + C.BODY_H) {
      this.die('dead', host);
      host.emit({ type: 'sound', name: 'fell-out', x: this.x, y: t.height });
    }
  }

  private startFall(): void {
    if (FALLING.has(this.state)) return;
    this.fallStartY = this.y;
    this.setState('fall');
  }

  /** Drops up to `n` px; returns true if it landed. */
  private fallBy(t: Terrain, n: number): boolean {
    for (let i = 0; i < n; i++) {
      if (t.isSolid(this.x, this.y)) return true;
      this.y++;
    }
    return t.isSolid(this.x, this.y);
  }

  private stepFall(host: CritterHost): void {
    if (this.state === 'fall' && this.floater && this.age >= C.FLOAT_OPEN_TICKS) {
      this.setState('float');
      host.emit({ type: 'sound', name: 'float', x: this.x, y: this.y });
    }
    const speed = this.state === 'float' ? C.FLOAT_SPEED : C.FALL_SPEED;
    if (!this.fallBy(host.terrain, speed)) return;
    if (!this.floater && this.y - this.fallStartY > C.SPLAT_HEIGHT) {
      this.die('splat', host);
    } else {
      this.setState('walk');
    }
  }

  private blockerAhead(host: CritterHost): boolean {
    for (const o of host.critters) {
      if (o === this || o.state !== 'block') continue;
      const dx = o.x - this.x;
      if (dx * this.dir > 0 && Math.abs(dx) <= C.BLOCK_RADIUS && Math.abs(o.y - this.y) < C.BODY_H) return true;
    }
    return false;
  }

  private stepWalk(host: CritterHost): void {
    const t = host.terrain;
    if (!t.isSolid(this.x, this.y)) {
      this.startFall();
      return;
    }
    if (this.blockerAhead(host)) {
      this.dir = this.dir === 1 ? -1 : 1;
      return;
    }
    const nx = this.x + this.dir;
    if (t.isSolid(nx, this.y - 1)) {
      // Something at foot level: find the top of it within step height.
      let k = this.y - 1;
      const limit = this.y - 1 - C.MAX_STEP_UP;
      while (k >= limit && t.isSolid(nx, k)) k--;
      if (k < limit) {
        if (this.climber) this.setState('climb');
        else this.dir = this.dir === 1 ? -1 : 1;
        return;
      }
      this.x = nx;
      this.y = k + 1;
    } else if (!t.isSolid(nx, this.y)) {
      const d = groundBelow(t, nx, this.y);
      if (d >= 0) {
        this.x = nx;
        this.y += d;
        return;
      }
      // Step over hairline cracks (e.g. the seam between a plank and a ledge).
      for (let g = 1; g <= C.MAX_GAP; g++) {
        const gx = nx + this.dir * g;
        if (t.isSolid(gx, this.y - 1)) break;
        const gd = groundBelow(t, gx, this.y);
        if (gd >= 0) {
          this.x = gx;
          this.y += gd;
          return;
        }
      }
      this.x = nx;
      this.startFall();
    } else {
      this.x = nx;
    }
  }

  private stepClimb(t: Terrain): void {
    if (!t.isSolid(this.x + this.dir, this.y - 1)) {
      // The wall ended at foot level: pull up over the edge.
      if (t.isSolid(this.x + this.dir, this.y)) this.setState('hoist');
      else this.startFall();
      return;
    }
    if (this.age % C.CLIMB_PERIOD !== 0) return;
    if (t.isSolid(this.x, this.y - C.BODY_H - 1) || this.y - C.BODY_H <= 0) {
      // Bumped a ceiling: let go and fall away from the wall.
      this.dir = this.dir === 1 ? -1 : 1;
      this.x += this.dir;
      this.startFall();
      return;
    }
    this.y--;
  }

  private stepBuild(host: CritterHost): void {
    const t = host.terrain;
    const phase = this.age % C.BUILD_PERIOD;
    if (phase === C.BUILD_PERIOD / 2) {
      if (!t.isSolid(this.x, this.y)) {
        this.startFall();
        return;
      }
      const px = this.dir === 1 ? this.x - 2 : this.x + 3 - C.PLANK_W;
      t.fill(px, this.y - C.BUILD_RISE, C.PLANK_W, C.PLANK_H, MAT.PLANK);
      this.planks++;
      host.emit({ type: 'sound', name: this.planks >= C.PLANKS_PER_BUILD - 2 ? 'planks-low' : 'plank', x: this.x, y: this.y });
    } else if (phase === 0) {
      const nx = this.x + this.dir * C.BUILD_ADVANCE;
      const ny = this.y - C.BUILD_RISE;
      const probeX = nx + this.dir * C.BODY_HALF_W;
      const bumped =
        t.isSolid(probeX, ny - 1) ||
        t.isSolid(probeX, ny - (C.BODY_H >> 1)) ||
        t.isSolid(probeX, ny - C.BODY_H + 2) ||
        t.isSolid(nx, ny - C.BODY_H);
      if (bumped) {
        this.dir = this.dir === 1 ? -1 : 1;
        this.setState('walk');
        host.emit({ type: 'sound', name: 'reject', x: this.x, y: this.y });
        return;
      }
      this.x = nx;
      this.y = ny;
      if (this.planks >= C.PLANKS_PER_BUILD) {
        this.setState('shrug');
        host.emit({ type: 'sound', name: 'shrug', x: this.x, y: this.y });
      }
    }
  }

  private stepBash(host: CritterHost): void {
    const t = host.terrain;
    const d = this.dir;
    const phase = this.age % C.BASH_PERIOD;
    if (phase === 1) {
      const front = this.x + d * C.BODY_HALF_W;
      const top = this.y - C.BASH_H;
      // Body-wide slot plus a rounded leading edge; the floor row stays.
      const slotX = d === 1 ? this.x : front - 3;
      const r1 = t.carveRect(slotX, top, C.BODY_HALF_W + 4, C.BASH_H, d);
      const r2 = t.carveEllipse(front + d * 3, this.y - (C.BASH_H >> 1), C.BASH_REACH, C.BASH_H >> 1, d, this.y);
      if (r1.cleared + r2.cleared > 0) {
        host.emit({ type: 'carve', x: front + d * 6, y: this.y - (C.BASH_H >> 1), dir: d, amount: r1.cleared + r2.cleared });
      }
      const lookX = d === 1 ? front + 1 : front - C.BASH_REACH - C.BASH_LOOK;
      const w = C.BASH_REACH + C.BASH_LOOK;
      if (!t.anySolid(lookX, top, w, C.BASH_H)) {
        this.setState('walk');
      } else if (!t.anyClearable(lookX, top, w, C.BASH_H, d)) {
        this.setState('walk');
        host.emit({ type: 'sound', name: 'reject', x: this.x, y: this.y });
      }
      return;
    }
    if (phase >= C.BASH_PERIOD - C.BASH_ADVANCE || phase === 0) {
      if (t.isSolid(this.x + d, this.y - 1) && t.isSolid(this.x + d, this.y - 2)) {
        // Unbashable lip in the way.
        this.setState('walk');
        return;
      }
      this.x += d;
      let drop = 0;
      while (drop <= 3 && !t.isSolid(this.x, this.y + drop)) drop++;
      if (drop > 3) this.startFall();
      else this.y += drop;
    }
  }

  private stepMine(host: CritterHost): void {
    const t = host.terrain;
    const d = this.dir;
    const phase = this.age % C.MINE_PERIOD;
    if (phase === 1) {
      const cx = this.x + d * 5;
      const cy = this.y - 11;
      const r = C.MINE_RADIUS;
      let blockedAhead = 0;
      let cleared = 0;
      const res = t.carve(cx - r, cy - r, r * 2 + 1, r * 2 + 1, d, (px, py) => {
        const dx = px - cx;
        const dy = py - cy;
        if (dx * dx + dy * dy > r * r) return false;
        return true;
      });
      cleared = res.cleared;
      // Steel only stops a miner when it lies ahead of the body.
      if (res.blocked > 0) {
        const aheadX = d === 1 ? this.x + C.BODY_HALF_W : cx - r;
        blockedAhead = countUnclearable(t, aheadX, this.y - C.BODY_H, r + 1, C.BODY_H + 4, d);
      }
      if (cleared > 0) host.emit({ type: 'carve', x: cx + d * 6, y: this.y, dir: d, amount: cleared });
      if (blockedAhead > 0) {
        this.setState('walk');
        host.emit({ type: 'sound', name: 'reject', x: this.x, y: this.y });
      }
      return;
    }
    if (phase === C.MINE_PERIOD >> 1) {
      this.x += d * C.MINE_ADVANCE_X;
      this.y += C.MINE_ADVANCE_Y;
      let drop = 0;
      while (drop <= 3 && !t.isSolid(this.x, this.y + drop)) drop++;
      if (drop > 3) this.startFall();
      else this.y += drop;
    }
  }

  private stepDig(host: CritterHost): void {
    const t = host.terrain;
    const x0 = this.x - C.DIG_HALF_W;
    const w = C.DIG_HALF_W * 2 + 1;
    if (!t.anySolid(x0, this.y, w, 1)) {
      this.startFall();
      return;
    }
    if (this.age % C.DIG_PERIOD !== 1) return;
    const res = t.carveRect(x0, this.y, w, 1, 0);
    if (res.cleared > 0) {
      host.emit({ type: 'carve', x: this.x, y: this.y, dir: 0, amount: res.cleared });
      this.y++;
    } else {
      this.setState('walk');
      host.emit({ type: 'sound', name: 'reject', x: this.x, y: this.y });
    }
  }

  private explode(host: CritterHost): void {
    const cy = this.y - (C.BODY_H >> 2);
    host.terrain.carveDisc(this.x, cy, C.EXPLODE_RADIUS, 0);
    host.emit({ type: 'explode', x: this.x, y: cy, r: C.EXPLODE_RADIUS });
    host.emit({ type: 'sound', name: 'explode', x: this.x, y: cy });
    this.fuse = 0;
    this.state = 'dead';
  }
}

/** Distance (0..MAX_STEP_DOWN) down from y to the ground at column x, or -1. */
function groundBelow(t: Terrain, x: number, y: number): number {
  for (let d = 0; d <= C.MAX_STEP_DOWN; d++) if (t.isSolid(x, y + d)) return d;
  return -1;
}

function countUnclearable(t: Terrain, x: number, y: number, w: number, h: number, dir: number): number {
  let n = 0;
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const m = t.get(xx, yy);
      if (m !== MAT.AIR && (m === MAT.STEEL || (dir === 1 ? m === MAT.ONEWAY_LEFT : m === MAT.ONEWAY_RIGHT))) n++;
    }
  }
  return n;
}
