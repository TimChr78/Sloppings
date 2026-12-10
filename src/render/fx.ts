import { Container, Sprite } from 'pixi.js';
import type { SimEvent } from '../sim/critter';
import type { LevelObject } from '../sim/level';
import { MAT } from '../sim/materials';
import type { Terrain } from '../sim/terrain';
import type { Atlas } from './atlas';

const MAX_PARTICLES = 500;
const GRAVITY = 420; // sim px / s²

interface Particle {
  sprite: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  /** Air drag per second (0 = none). */
  drag: number;
  spin: number;
  age: number;
  life: number;
  /** Size (sim px, larger side) at birth and at death. */
  size0: number;
  size1: number;
  /** Fraction of life spent fading out at the end. */
  fade: number;
  /** Still sprite, or animation frames played once over the particle's life. */
  frame: string;
  frames: string[] | null;
  /** For animations: the largest frame's larger side, in art px (size is relative to it). */
  frameMax: number;
  alpha: number;
  /** Drops to the floor and stops instead of passing through terrain. */
  lands: boolean;
  /** Sideways sway for falling leaves: amplitude (px/s) and phase. */
  sway: number;
  phase: number;
  /** Animation frames play this many times over the life. */
  loops: number;
  /** Circles a point instead of flying: centre, radius (x; y is squashed) and angular speed. */
  orbit: { cx: number; cy: number; r: number; w: number } | null;
}

interface Firefly {
  sprite: Sprite;
  hx: number;
  hy: number;
  phase: number;
  speed: number;
  /** Fades out over solid terrain. */
  vis: number;
}

export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FX_NAMES = ['dirt', 'rock', 'dust', 'leaf', 'firefly', 'sparkle', 'explosion', 'splash', 'flame', 'spout', 'star', 'ring', 'ember', 'smoke', 'soot', 'bubble', 'drop', 'ripple'] as const;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

/**
 * Cosmetic particles: debris and dust from digging, explosions, splashes,
 * sparkles at the exit, and ambient fireflies and falling leaves. Driven by
 * sim events but never feeds back into the simulation.
 */
export class Fx {
  readonly container = new Container();
  private readonly glowLayer = new Container();
  private readonly particles: Particle[] = [];
  private readonly free: Sprite[] = [];
  private readonly fireflies: Firefly[] = [];
  private readonly f: Record<(typeof FX_NAMES)[number], string[]>;
  private leafTimer = 0;
  private moteTimer = 0;
  private ambientTimer = 0;
  private time = 0;

  constructor(
    private readonly atlas: Atlas,
    private readonly terrain: Terrain,
    private readonly objects: readonly LevelObject[] = [],
  ) {
    this.f = Object.fromEntries(FX_NAMES.map((n) => [n, atlas.list(`${n}-`)])) as Fx['f'];
    this.glowLayer.blendMode = 'add';
    this.container.addChild(this.glowLayer);
    // A few fireflies per screenful of level, wandering around fixed homes.
    const n = Math.min(24, Math.round((terrain.width * terrain.height) / 45000));
    for (let i = 0; i < n; i++) {
      const sprite = new Sprite();
      sprite.anchor.set(0.5);
      atlas.setFrame(sprite, pick(this.f.firefly), 7);
      this.glowLayer.addChild(sprite);
      this.fireflies.push({
        sprite,
        hx: rand(0, terrain.width),
        hy: rand(0, terrain.height * 0.85),
        phase: rand(0, 100),
        speed: rand(0.15, 0.35),
        vis: 0,
      });
    }
  }

  event(e: SimEvent): void {
    switch (e.type) {
      case 'carve':
        this.debris(e.x, e.y, e.dir, Math.min(4, 1 + Math.floor(e.amount / 40)), 1);
        if (Math.random() < 0.35) this.puff(e.x, e.y - 4, rand(9, 13));
        break;
      case 'explode':
        this.spawn({ x: e.x, y: e.y, size0: e.r * 2.4, size1: e.r * 2.7, life: 0.9, frames: this.f.explosion, fade: 0.2 });
        this.debris(e.x, e.y, 0, 14, 2.2);
        for (let i = 0; i < 3; i++) this.puff(e.x + rand(-e.r, e.r) * 0.5, e.y + rand(-e.r, e.r) * 0.4, rand(16, 24));
        break;
      case 'sound':
        if (e.name === 'drown') this.drown(e.x, e.y);
        else if (e.name === 'burn') this.burn(e.x, e.y);
        else if (e.name === 'splat') this.splat(e.x, e.y);
        else if (e.name === 'saved') for (let i = 0; i < 4; i++) this.sparkle(e.x + rand(-8, 8), e.y - rand(6, 22));
        else if (e.name === 'plank') {
          this.puff(e.x + rand(-4, 4), e.y - 2, rand(6, 9));
          this.sparkle(e.x + rand(-3, 3), e.y - 3);
        } else if (e.name === 'planks-low') {
          this.puff(e.x + rand(-4, 4), e.y - 2, rand(7, 10));
          for (let i = 0; i < 3; i++) {
            this.spawn({
              x: e.x + rand(-5, 5),
              y: e.y - rand(14, 22),
              vx: rand(-12, 12),
              vy: -rand(24, 46),
              drag: 1.4,
              size0: rand(5, 8),
              size1: 1.5,
              life: rand(0.45, 0.7),
              fade: 0.55,
              frame: pick(this.f.ember),
              glow: true,
              alpha: 0.95,
            });
          }
        } else if (e.name === 'reject') {
          for (let i = 0; i < 4; i++) {
            this.spawn({
              x: e.x + rand(-4, 4),
              y: e.y - rand(6, 14),
              vx: rand(-35, 35),
              vy: -rand(20, 50),
              g: GRAVITY * 0.5,
              size0: rand(3.5, 5.5),
              size1: 1,
              life: rand(0.28, 0.45),
              fade: 0.5,
              frame: pick(this.f.ember),
              glow: true,
              alpha: 0.9,
            });
          }
        } else if (e.name === 'assign') {
          this.spawn({
            x: e.x,
            y: e.y - 12,
            size0: 8,
            size1: 30,
            life: 0.38,
            fade: 0.75,
            frame: pick(this.f.ring),
            upright: true,
            glow: true,
            alpha: 0.88,
          });
          for (let i = 0; i < 4; i++) this.sparkle(e.x + rand(-7, 7), e.y - rand(8, 22));
        }
        break;
      default:
        break;
    }
  }

  /** `dt` in seconds of game time (0 while paused); `view` is the visible part of the level. */
  update(dt: number, view: ViewRect): void {
    this.time += dt;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.release(p, i);
        continue;
      }
      // Waiting to start (spawned with a delay).
      p.sprite.visible = p.age >= 0;
      if (p.age < 0) continue;
      this.move(p, dt);
      const k = p.age / p.life;
      const s = p.sprite;
      const size = p.size0 + (p.size1 - p.size0) * k;
      if (p.frames) {
        const n = p.frames.length;
        const fi = Math.floor(k * n * p.loops);
        const fr = p.frames[p.loops > 1 ? fi % n : Math.min(n - 1, fi)];
        this.atlas.setFrameScale(s, fr, size / p.frameMax);
      } else if (p.size1 !== p.size0) {
        this.atlas.setFrame(s, p.frame, size);
      }
      s.position.set(p.x, p.y);
      s.rotation += p.spin * dt;
      // Orbiting: the far side of the circle (behind the head) is dimmer.
      const far = p.orbit ? 0.6 + 0.4 * Math.sin(p.phase + p.age * p.orbit.w) : 1;
      s.alpha = p.alpha * far * (k > 1 - p.fade ? (1 - k) / p.fade : 1);
    }
    this.updateFireflies(view);
    this.leaves(dt, view);
    this.dustMotes(dt, view);
    this.objectAmbience(dt, view);
  }

  private move(p: Particle, dt: number): void {
    if (p.orbit) {
      const o = p.orbit;
      const a = p.phase + p.age * o.w;
      p.x = o.cx + Math.cos(a) * o.r;
      p.y = o.cy + Math.sin(a) * o.r * 0.35;
      return;
    }
    p.vy += p.g * dt;
    if (p.drag) {
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vy *= d;
    }
    const sway = p.sway ? Math.sin(p.age * 2.2 + p.phase) * p.sway : 0;
    const nx = p.x + (p.vx + sway) * dt;
    const ny = p.y + p.vy * dt;
    if (p.lands && this.solid(nx, ny)) {
      // Rest on the surface: stop and let it fade where it fell.
      p.vx = p.vy = p.spin = p.sway = 0;
      p.g = 0;
      p.life = Math.min(p.life, p.age + 0.5);
      p.fade = 1;
      return;
    }
    p.x = nx;
    p.y = ny;
  }

  private solid(x: number, y: number): boolean {
    const t = this.terrain;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    return xi >= 0 && yi >= 0 && xi < t.width && yi < t.height && t.mat[yi * t.width + xi] !== MAT.AIR;
  }

  /** Clods or chips (matching what's nearby) thrown off a dig, away from the digger. */
  private debris(x: number, y: number, dir: number, n: number, power: number): void {
    const kind = this.isNearRock(x, y) ? this.f.rock : this.f.dirt;
    for (let i = 0; i < n; i++) {
      const side = dir || (Math.random() < 0.5 ? -1 : 1);
      this.spawn({
        x: x + rand(-3, 3),
        y: y - rand(2, 8),
        vx: (-side * rand(15, 55) + rand(-15, 15)) * power,
        vy: -rand(50, 110) * power,
        g: GRAVITY,
        spin: rand(-8, 8),
        size0: rand(3, 5.5) * (power > 1 ? 1.3 : 1),
        life: rand(0.7, 1.1),
        fade: 0.3,
        frame: pick(kind),
        lands: true,
      });
    }
  }

  isNearRock(x: number, y: number): boolean {
    const t = this.terrain;
    let rock = 0;
    let soil = 0;
    for (let dy = -10; dy <= 10; dy += 4) {
      for (let dx = -10; dx <= 10; dx += 4) {
        const xi = Math.floor(x + dx);
        const yi = Math.floor(y + dy);
        if (xi < 0 || yi < 0 || xi >= t.width || yi >= t.height) continue;
        const m = t.mat[yi * t.width + xi];
        if (m === MAT.ROCK || m === MAT.ONEWAY_LEFT || m === MAT.ONEWAY_RIGHT) rock++;
        else if (m === MAT.SOIL) soil++;
      }
    }
    return rock > soil;
  }

  private puff(x: number, y: number, size: number): void {
    this.spawn({ x, y, vx: rand(-8, 8), vy: -rand(6, 16), drag: 1.5, size0: size * 0.6, size1: size * 1.3, life: rand(0.6, 0.9), fade: 0.7, frame: pick(this.f.dust), spin: rand(-0.6, 0.6), alpha: 0.8 });
  }

  /** A dust ring flattened on the ground and stars circling where the head was. */
  private splat(x: number, y: number): void {
    this.spawn({ x, y: y - 1, size0: 16, size1: 34, life: 0.7, fade: 0.7, frame: pick(this.f.ring), upright: true, alpha: 0.9 });
    for (let i = 0; i < 2; i++) this.puff(x + rand(-6, 6), y - 3, rand(10, 14));
    const stars = this.f.star;
    for (let i = 0; i < 3; i++) {
      this.spawn({ x, y, size0: 6.5, life: 1.5, fade: 0.3, frame: stars[i % stars.length], upright: true, orbit: { cx: x, cy: y - 10, r: 9, w: 4.5 }, phase: (i * Math.PI * 2) / 3 });
    }
  }

  /** Flames over the critter, then embers, smoke wisps and soot flakes that outlive it. */
  private burn(x: number, y: number): void {
    this.spawn({ x, y: y + 1, size0: 30, size1: 26, life: 1.05, fade: 0.35, frames: this.f.flame, loops: 4, anchorY: 0.95, alpha: 0.95 });
    for (let i = 0; i < 7; i++) {
      this.spawn({ x: x + rand(-6, 6), y: y - rand(4, 20), vx: rand(-10, 10), vy: -rand(18, 40), drag: 0.8, size0: rand(2.5, 4), size1: 1, life: rand(0.7, 1.5), fade: 0.5, frame: pick(this.f.ember), glow: true, delay: rand(0, 0.8) });
    }
    for (let i = 0; i < 3; i++) {
      this.spawn({ x: x + rand(-5, 5), y: y - rand(8, 16), vx: rand(-3, 3), vy: -rand(10, 16), size0: 9, size1: 15, life: rand(1.2, 1.7), fade: 0.6, frame: this.f.smoke[i % this.f.smoke.length], upright: true, alpha: 0.75, delay: 0.5 + i * 0.25 });
    }
    for (let i = 0; i < 3; i++) {
      this.spawn({ x: x + rand(-6, 6), y: y - rand(6, 18), vx: rand(-15, 15), vy: -rand(10, 30), g: GRAVITY * 0.4, spin: rand(-4, 4), size0: rand(2.5, 4), life: 1.6, fade: 0.4, frame: pick(this.f.soot), lands: true, delay: rand(0.6, 1) });
    }
  }

  /** A column of water, drops, bubbles rising where the critter sank, and spreading ripples. */
  private drown(x: number, y: number): void {
    this.spawn({ x, y: y + 2, size0: 30, size1: 34, life: 0.7, fade: 0.3, frames: this.f.spout, anchorY: 0.95 });
    for (let i = 0; i < 5; i++) {
      this.spawn({ x: x + rand(-4, 4), y: y - rand(6, 14), vx: rand(-35, 35), vy: -rand(60, 110), g: GRAVITY, size0: rand(2, 3), life: rand(0.5, 0.8), fade: 0.3, frame: pick(this.f.drop), upright: true });
    }
    for (let i = 0; i < 6; i++) {
      this.spawn({ x: x + rand(-4, 4), y: y + rand(4, 10), vy: -rand(14, 22), size0: rand(2, 4), life: rand(0.5, 0.8), fade: 0.3, frame: pick(this.f.bubble), upright: true, sway: rand(4, 8), delay: 0.3 + rand(0, 1.1) });
    }
    for (let i = 0; i < 3; i++) {
      this.spawn({ x, y, size0: 12, size1: 30, life: 1.1, fade: 1, frame: this.f.ripple[i % this.f.ripple.length], upright: true, alpha: 0.8, delay: 0.15 + i * 0.4 });
    }
  }

  private sparkle(x: number, y: number): void {
    this.spawn({ x, y, vx: rand(-10, 10), vy: -rand(15, 35), drag: 1, size0: rand(6, 10), size1: 2, life: rand(0.5, 0.9), fade: 0.5, frame: pick(this.f.sparkle), spin: rand(-3, 3), glow: true });
  }

  /** Every couple of seconds a leaf drifts down somewhere in view. */
  private leaves(dt: number, v: ViewRect): void {
    this.leafTimer -= dt;
    if (this.leafTimer > 0) return;
    this.leafTimer = rand(1.2, 3);
    this.spawn({
      x: rand(v.x, v.x + v.w),
      y: v.y - 10,
      vy: rand(12, 20),
      size0: rand(5, 7),
      life: (v.h + 20) / 14,
      fade: 0.1,
      frame: pick(this.f.leaf),
      spin: rand(-1.2, 1.2),
      sway: rand(10, 18),
      lands: true,
    });
  }

  /** Sunlit forest pollen/dust motes drifting slowly down-right along the top-left sunbeams. */
  private dustMotes(dt: number, v: ViewRect): void {
    if (dt <= 0) return;
    this.moteTimer -= dt;
    if (this.moteTimer > 0) return;
    this.moteTimer = rand(0.18, 0.42);
    const x = rand(v.x, v.x + v.w);
    const y = rand(v.y, v.y + v.h * 0.85);
    if (this.solid(x, y)) return;
    this.spawn({
      x,
      y,
      vx: rand(3, 8),
      vy: rand(2, 6),
      size0: rand(1.6, 3.2),
      size1: rand(1.0, 2.2),
      life: rand(2.8, 5.2),
      fade: 0.45,
      frame: pick(this.f.firefly),
      sway: rand(2, 5),
      glow: true,
      alpha: rand(0.18, 0.34),
    });
  }

  /** Continuous ambient embers/smoke over fire patches and gentle portal sparkles at exits. */
  private objectAmbience(dt: number, v: ViewRect): void {
    if (dt <= 0 || this.objects.length === 0) return;
    this.ambientTimer -= dt;
    if (this.ambientTimer > 0) return;
    this.ambientTimer = rand(0.16, 0.32);
    for (const o of this.objects) {
      if (o.type === 'fire') {
        if (o.x + o.w < v.x - 40 || o.x > v.x + v.w + 40) continue;
        const ex = rand(o.x + 6, o.x + Math.max(8, o.w - 6));
        const ey = o.y + o.h - rand(4, 14);
        this.spawn({
          x: ex,
          y: ey,
          vx: rand(-6, 6),
          vy: -rand(16, 34),
          drag: 0.45,
          size0: rand(2.0, 3.6),
          size1: 0.8,
          life: rand(0.9, 1.7),
          fade: 0.55,
          frame: pick(this.f.ember),
          sway: rand(5, 11),
          glow: true,
          alpha: 0.85,
        });
        if (Math.random() < 0.25) {
          this.spawn({
            x: ex,
            y: ey - 6,
            vx: rand(-2, 4),
            vy: -rand(9, 15),
            size0: 8,
            size1: 16,
            life: rand(1.4, 2.2),
            fade: 0.7,
            frame: pick(this.f.smoke),
            upright: true,
            alpha: 0.28,
          });
        }
      } else if (o.type === 'exit' && Math.random() < 0.45) {
        const cx = o.x + o.w / 2;
        if (cx < v.x - 60 || cx > v.x + v.w + 60) continue;
        this.spawn({
          x: cx + rand(-14, 14),
          y: o.y + o.h - rand(6, 30),
          vx: rand(-4, 4),
          vy: -rand(8, 18),
          drag: 0.5,
          size0: rand(3.5, 6),
          size1: 1,
          life: rand(0.8, 1.4),
          fade: 0.55,
          frame: pick(this.f.sparkle),
          spin: rand(-2, 2),
          glow: true,
          alpha: 0.55,
        });
      }
    }
  }

  private updateFireflies(v: ViewRect): void {
    const t = this.time;
    for (const f of this.fireflies) {
      const a = t * f.speed + f.phase;
      const x = f.hx + Math.sin(a * 1.3) * 40 + Math.sin(a * 3.1) * 8;
      const y = f.hy + Math.sin(a * 0.9 + 1) * 22 + Math.sin(a * 4.3) * 4;
      const onScreen = x > v.x - 20 && x < v.x + v.w + 20 && y > v.y - 20 && y < v.y + v.h + 20;
      f.sprite.visible = onScreen;
      if (!onScreen) continue;
      f.vis += ((this.solid(x, y) ? 0 : 1) - f.vis) * 0.08;
      f.sprite.position.set(x, y);
      f.sprite.alpha = f.vis * (0.55 + 0.45 * Math.sin(a * 7 + f.phase));
      // Face the way it's drifting.
      const dx = Math.cos(a * 1.3) * 1.3;
      f.sprite.scale.x = Math.abs(f.sprite.scale.x) * (dx < 0 ? -1 : 1);
    }
  }

  private spawn(o: {
    x: number;
    y: number;
    vx?: number;
    vy?: number;
    g?: number;
    drag?: number;
    spin?: number;
    size0: number;
    size1?: number;
    life: number;
    fade: number;
    frame?: string;
    frames?: string[];
    lands?: boolean;
    sway?: number;
    glow?: boolean;
    alpha?: number;
    anchorY?: number;
    /** Keep the sprite upright instead of giving it a random turn. */
    upright?: boolean;
    loops?: number;
    orbit?: Particle['orbit'];
    phase?: number;
    /** Seconds before it appears. */
    delay?: number;
  }): void {
    if (this.particles.length >= MAX_PARTICLES) this.release(this.particles[0], 0);
    const frame = o.frame ?? o.frames?.[0];
    if (!frame) return; // sheet lacks this effect
    const sprite = this.free.pop() ?? new Sprite();
    sprite.anchor.set(0.5, o.anchorY ?? 0.5);
    sprite.rotation = o.frames || o.upright ? 0 : rand(0, Math.PI * 2);
    sprite.visible = !o.delay;
    const frameMax = o.frames ? Math.max(...o.frames.map((f) => Math.max(this.atlas.art(f).w, this.atlas.art(f).h))) : 0;
    if (o.frames) this.atlas.setFrameScale(sprite, frame, o.size0 / frameMax);
    else this.atlas.setFrame(sprite, frame, o.size0);
    sprite.position.set(o.x, o.y);
    sprite.alpha = o.alpha ?? 1;
    (o.glow ? this.glowLayer : this.container).addChild(sprite);
    this.particles.push({
      sprite,
      x: o.x,
      y: o.y,
      vx: o.vx ?? 0,
      vy: o.vy ?? 0,
      g: o.g ?? 0,
      drag: o.drag ?? 0,
      spin: o.frames ? 0 : (o.spin ?? 0),
      age: -(o.delay ?? 0),
      life: o.life,
      size0: o.size0,
      size1: o.size1 ?? o.size0,
      fade: o.fade,
      frame,
      frames: o.frames ?? null,
      frameMax,
      alpha: o.alpha ?? 1,
      lands: o.lands ?? false,
      sway: o.sway ?? 0,
      phase: o.phase ?? rand(0, 6),
      loops: o.loops ?? 1,
      orbit: o.orbit ?? null,
    });
  }

  private release(p: Particle, i: number): void {
    p.sprite.removeFromParent();
    this.free.push(p.sprite);
    this.particles.splice(i, 1);
  }

  destroy(): void {
    this.container.destroy({ children: true });
    for (const s of this.free) s.destroy();
  }
}
