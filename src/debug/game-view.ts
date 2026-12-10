import { Application, Container, Graphics } from 'pixi.js';
import { BODY_H, BODY_HALF_W, TICK_MS } from '../sim/constants';
import type { Critter } from '../sim/critter';
import type { Command, CommandInput, LevelDef, Replay, Skill } from '../sim/level';
import { World } from '../sim/world';
import { Atlas } from '../render/atlas';
import { Backdrop } from '../render/backdrop';
import { poseCritter } from '../render/critter-anims';
import { CritterRig, loadCritterAtlas, RIG_HEIGHT, setCritterDetail } from '../render/critter-rig';
import { Foreground } from '../render/foreground';
import { Fx } from '../render/fx';
import { LevelObjectsView } from '../render/level-objects';
import { TerrainRenderer } from '../render/terrain-renderer';
import { worldStyle } from '../render/world-styles';

let fxAtlas: Promise<Atlas> | null = null;
function loadFxAtlas(): Promise<Atlas> {
  return (fxAtlas ??= Atlas.load('fx/fx.json'));
}

/** Critter height on screen at default zoom, in CSS px, on a 1080 px tall viewport. */
const CRITTER_PX_AT_1080 = 80;
/** On touch screens the critter is never smaller than this (CSS px) at default zoom, so it can be tapped. */
const CRITTER_PX_TOUCH_MIN = 40;
/** A tap picks a critter within this many CSS px of its body. */
const TOUCH_SLOP_PX = 20;
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const MIN_ZOOM_FACTOR = 0.5;
const MAX_ZOOM_FACTOR = 2.5;
const MAX_STEPS_PER_FRAME = 16;

export type Speed = 1 | 2 | 4;

/**
 * Debug game view: runs the fixed-tick loop, draws terrain, objects and
 * rigged critters, and turns pointer input into commands.
 */
export class GameView {
  world!: World;
  selected: Skill = 'digger';
  speed: Speed = 1;
  paused = false;
  /** Commands still to feed while watching a replay; null when the player is in control. */
  playback: Command[] | null = null;
  hovered: Critter | null = null;
  onChange: () => void = () => {};

  private readonly layer = new Container();
  private objects: LevelObjectsView | null = null;
  private fx: Fx | null = null;
  /** Hover rings, drawn over the critters. */
  private readonly crittersGfx = new Graphics();
  private readonly crittersLayer = new Container();
  /** One puppet per live critter, by critter id. */
  private readonly rigs = new Map<number, CritterRig>();
  private terrainView: TerrainRenderer | null = null;
  private backdrop: Backdrop | null = null;
  private foreground: Foreground | null = null;
  private loadToken = 0;
  private acc = 0;
  private renderTime = 0;
  private zoom = 1;
  private camX = 0;
  private camY = 0;
  private level!: LevelDef;
  private keysDown = new Set<string>();
  /** Screen px along the bottom covered by the HUD: the camera may scroll the level's bottom up past it. */
  private bottomInset = 0;

  private constructor(private readonly app: Application) {
    app.stage.addChild(this.layer);
  }

  static async create(parent: HTMLElement): Promise<GameView> {
    const app = new Application();
    await app.init({
      resizeTo: parent,
      background: '#16241d',
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 3),
      // Terrain shaders are GLSL for now; WebGL2 runs everywhere we target.
      preference: 'webgl',
    });
    parent.appendChild(app.canvas);
    const view = new GameView(app);
    view.bindInput(app.canvas);
    app.ticker.add((t) => view.frame(t.deltaMS));
    app.renderer.on('resize', () => view.clampCamera());
    return view;
  }

  async load(level: LevelDef, replay?: Replay): Promise<void> {
    const token = ++this.loadToken;
    const [style, fxAtlas] = await Promise.all([worldStyle(level.world), loadFxAtlas(), loadCritterAtlas()]);
    if (token !== this.loadToken) return; // a newer load started meanwhile
    this.level = level;
    this.world = new World(level);
    this.playback = replay ? [...replay.commands].sort((a, b) => a.tick - b.tick) : null;
    this.acc = 0;
    this.paused = false;
    this.layer.removeChildren();
    for (const r of this.rigs.values()) r.root.destroy({ children: true });
    this.rigs.clear();
    this.terrainView?.destroy();
    this.terrainView = new TerrainRenderer(this.world.terrain, style);
    this.backdrop?.destroy();
    this.backdrop = new Backdrop(style.backdrop);
    this.app.stage.addChildAt(this.backdrop.container, 0);
    this.foreground?.destroy();
    this.foreground = style.foreground ? new Foreground(style.foreground) : null;
    if (this.foreground) this.app.stage.addChild(this.foreground.container);
    this.objects?.destroy();
    this.objects = new LevelObjectsView(style.objects, this.world, style);
    this.fx?.destroy();
    this.fx = new Fx(fxAtlas, this.world.terrain, this.world.level.objects);
    this.layer.addChild(
      this.objects.back,
      this.terrainView.container,
      this.objects.front,
      this.objects.terrainTrim,
      this.crittersLayer,
      this.objects.hazards,
      this.objects.decorFront,
      this.objects.lights,
      this.fx.container,
      this.crittersGfx,
    );
    this.renderTime = 0;
    this.zoom = this.defaultZoom();
    this.camX = level.camera?.x ?? 0;
    this.camY = level.camera?.y ?? 0;
    this.clampCamera();
    this.onChange();
  }

  /** The HUD reports how much of the screen bottom its bar covers. */
  setBottomInset(px: number): void {
    this.bottomInset = Math.max(0, px);
    this.clampCamera();
  }

  /** Player command (ignored while watching a replay). */
  command(cmd: CommandInput): boolean {
    if (this.playback) return false;
    const ok = this.world.apply({ ...cmd, tick: this.world.tick });
    this.onChange();
    return ok;
  }

  // ---- loop -----------------------------------------------------------------

  private frame(dtMs: number): void {
    this.panWithKeys(dtMs);
    const w = this.world;
    if (!w) return;
    const running = !this.paused && !w.result;
    if (running) {
      this.acc += Math.min(dtMs, 100) * this.speed;
      let steps = 0;
      while (this.acc >= TICK_MS && steps < MAX_STEPS_PER_FRAME && !w.result) {
        this.feedPlayback();
        w.step();
        for (const e of w.drainEvents()) {
          this.fx?.event(e);
          if (e.type === 'sound' && e.name === 'saved') this.objects?.flareExit(e.x, e.y);
          else if (e.type === 'trap') this.objects?.snapTrap(e.object);
        }
        this.acc -= TICK_MS;
        steps++;
      }
      if (steps > 0) this.onChange();
    }
    this.terrainView?.sync();
    const alpha = this.paused || w.result ? 1 : Math.min(1, this.acc / TICK_MS);
    // Effects run on game time, so they freeze with pause and speed up with fast-forward; they
    // keep playing after the level ends (the last critter's explosion ends it).
    const fxDt = this.paused ? 0 : (Math.min(dtMs, 100) * this.speed) / 1000;
    this.renderTime += fxDt;
    this.terrainView?.setTime(this.renderTime);
    this.objects?.update(w, fxDt);
    this.fx?.update(fxDt, { x: this.camX, y: this.camY, w: this.app.screen.width / this.zoom, h: this.app.screen.height / this.zoom });
    this.drawCritters(alpha);
    this.layer.scale.set(this.zoom);
    this.layer.position.set(-this.camX * this.zoom, -this.camY * this.zoom);
    const cam = {
      x: this.camX,
      y: this.camY,
      zoom: this.zoom,
      maxY: this.maxCamY(),
      screenW: this.app.screen.width,
      screenH: this.app.screen.height,
    };
    this.backdrop?.update(cam, fxDt);
    this.foreground?.update(cam, fxDt);
  }

  private feedPlayback(): void {
    const q = this.playback;
    if (!q) return;
    while (q.length > 0 && q[0].tick <= this.world.tick) this.world.apply(q.shift()!);
  }

  // ---- drawing ----------------------------------------------------------------

  /** Poses each critter's rig at its interpolated position; rigs are created and dropped with their critters. */
  private drawCritters(alpha: number): void {
    const g = this.crittersGfx.clear();
    setCritterDetail((this.zoom * this.app.renderer.resolution * BODY_H) / RIG_HEIGHT);
    const seen = new Set<number>();
    for (const c of this.world.critters) {
      if (!c.alive) continue;
      seen.add(c.id);
      let rig = this.rigs.get(c.id);
      if (!rig) {
        rig = new CritterRig();
        this.rigs.set(c.id, rig);
        this.crittersLayer.addChild(rig.root);
      }
      const x = c.prevX + (c.x - c.prevX) * alpha;
      const y = c.prevY + (c.y - c.prevY) * alpha;
      rig.root.position.set(x, y);
      poseCritter(rig, { state: c.state, t: c.age + alpha, seed: c.id, fuse: c.fuse, climber: c.climber, floater: c.floater }, c.dir);
      if (c === this.hovered) {
        const pulse = 0.78 + 0.22 * Math.sin(this.renderTime * 7);
        g.ellipse(x, y, BODY_HALF_W + 9, 5).stroke({ width: 3.5, color: 0x5ff0ff, alpha: 0.28 * pulse });
        g.ellipse(x, y, BODY_HALF_W + 7, 4).stroke({ width: 1.4, color: 0x9ef8ff, alpha: 0.95 });
      }
    }
    for (const [id, rig] of this.rigs) {
      if (seen.has(id)) continue;
      rig.root.destroy({ children: true });
      this.rigs.delete(id);
    }
  }

  // ---- camera & input ----------------------------------------------------------

  private defaultZoom(): number {
    const px = (this.app.screen.height / 1080) * CRITTER_PX_AT_1080;
    return (COARSE ? Math.max(px, CRITTER_PX_TOUCH_MIN) : px) / BODY_H;
  }

  /** Zooms by `factor` keeping the level point under (clientX, clientY) where it is. */
  private zoomAt(clientX: number, clientY: number, factor: number): void {
    const before = this.toLevel(clientX, clientY);
    this.zoom *= factor;
    this.clampCamera();
    const after = this.toLevel(clientX, clientY);
    this.camX += before.x - after.x;
    this.camY += before.y - after.y;
    this.clampCamera();
  }

  private pickAt(clientX: number, clientY: number, touch: boolean): Critter | null {
    const p = this.toLevel(clientX, clientY);
    return this.world.pick(p.x, p.y, this.selected, touch ? Math.max(6, TOUCH_SLOP_PX / this.zoom) : 6);
  }

  private clampCamera(): void {
    if (!this.level) return;
    const base = this.defaultZoom();
    // Never zoom out past the point where the level is smaller than the screen.
    const fit = Math.max(this.app.screen.width / this.level.width, this.visibleH() / this.level.height);
    this.zoom = Math.max(base * MIN_ZOOM_FACTOR, fit, Math.min(base * MAX_ZOOM_FACTOR, this.zoom));
    const viewW = this.app.screen.width / this.zoom;
    this.camX = Math.max(0, Math.min(this.level.width - viewW, this.camX));
    this.camY = Math.max(0, Math.min(this.maxCamY(), this.camY));
  }

  /** Screen height not covered by the bottom HUD bar. */
  private visibleH(): number {
    return Math.max(1, this.app.screen.height - this.bottomInset);
  }

  /** Lowest camera position: the level's bottom edge sits on the HUD bar. */
  private maxCamY(): number {
    return Math.max(0, this.level.height - this.visibleH() / this.zoom);
  }

  private toLevel(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.app.canvas.getBoundingClientRect();
    return { x: this.camX + (clientX - r.left) / this.zoom, y: this.camY + (clientY - r.top) / this.zoom };
  }

  /**
   * One pointer: a tap assigns the selected skill, a drag scrolls. Two (touch): pinch zooms
   * around the point between the fingers and moving them pans; the gesture never counts as a tap.
   */
  private bindInput(canvas: HTMLCanvasElement): void {
    const pointers = new Map<number, { x: number; y: number }>();
    let drag: { x: number; y: number; camX: number; camY: number; moved: boolean; button: number } | null = null;
    let pinch: { dist: number; midX: number; midY: number } | null = null;
    const twoFingers = () => {
      const [a, b] = [...pointers.values()];
      return { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2 };
    };
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        pinch = twoFingers();
        if (drag) drag.moved = true; // a second finger turns the touch into a gesture, not a tap
      } else if (pointers.size === 1) {
        drag = { x: e.clientX, y: e.clientY, camX: this.camX, camY: this.camY, moved: false, button: e.button };
      }
      if (e.pointerType === 'touch' && this.world && pointers.size === 1) this.hovered = this.pickAt(e.clientX, e.clientY, true);
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (p) (p.x = e.clientX), (p.y = e.clientY);
      if (pinch && pointers.size >= 2) {
        const now = twoFingers();
        this.zoomAt(now.midX, now.midY, now.dist / pinch.dist);
        this.camX -= (now.midX - pinch.midX) / this.zoom;
        this.camY -= (now.midY - pinch.midY) / this.zoom;
        this.clampCamera();
        pinch = now;
        return;
      }
      if (drag && p) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > (e.pointerType === 'touch' ? 10 : 6)) drag.moved = true;
        if (drag.moved) {
          this.camX = drag.camX - dx / this.zoom;
          this.camY = drag.camY - dy / this.zoom;
          this.clampCamera();
        }
      }
      if (this.world && e.pointerType !== 'touch') this.hovered = this.pickAt(e.clientX, e.clientY, false);
    });
    const release = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (e.pointerType === 'touch') this.hovered = null;
      if (pointers.size > 0) {
        // Lifting one finger of a pinch: the other carries on as a drag from here.
        const [rest] = [...pointers.values()];
        if (drag) Object.assign(drag, { x: rest.x, y: rest.y, camX: this.camX, camY: this.camY });
        return false;
      }
      const d = drag;
      drag = null;
      return !!d && !d.moved && d.button === 0;
    };
    canvas.addEventListener('pointerup', (e) => {
      if (!release(e) || !this.world) return;
      const c = this.pickAt(e.clientX, e.clientY, e.pointerType === 'touch');
      if (c) this.command({ type: 'assign', critter: c.id, skill: this.selected });
    });
    canvas.addEventListener('pointercancel', (e) => void release(e));
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => this.keysDown.add(e.key));
    window.addEventListener('keyup', (e) => this.keysDown.delete(e.key));
    window.addEventListener('blur', () => this.keysDown.clear());
  }

  private panWithKeys(dtMs: number): void {
    if (!this.level) return;
    const k = this.keysDown;
    const v = (900 * dtMs) / 1000 / this.zoom;
    let moved = false;
    if (k.has('ArrowLeft') || k.has('a')) (this.camX -= v), (moved = true);
    if (k.has('ArrowRight') || k.has('d')) (this.camX += v), (moved = true);
    if (k.has('ArrowUp') || k.has('w')) (this.camY -= v), (moved = true);
    if (k.has('ArrowDown') || k.has('s')) (this.camY += v), (moved = true);
    if (moved) this.clampCamera();
  }
}
