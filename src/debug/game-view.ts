import { Application, Container, Graphics } from 'pixi.js';
import { SoundEngine } from '../audio/sound-engine';
import { BODY_H, BODY_HALF_W, TICK_MS, TICK_RATE } from '../sim/constants';
import type { Critter, SimEvent } from '../sim/critter';
import type { Command, CommandInput, LevelDef, Replay, Skill } from '../sim/level';
import { replayToTick } from '../sim/replay';
import { World } from '../sim/world';
import { Atlas } from '../render/atlas';
import { Backdrop } from '../render/backdrop';
import { poseCritter } from '../render/critter-anims';
import { CritterRig, loadCritterAtlas, RIG_HEIGHT, setCritterDetail } from '../render/critter-rig';
import { Foreground } from '../render/foreground';
import { Fx } from '../render/fx';
import { LevelObjectsView } from '../render/level-objects';
import { TerrainRenderer } from '../render/terrain-renderer';
import { worldStyle, type WorldLook } from '../render/world-styles';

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
const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export type Speed = 1 | 2 | 4;

export interface HoverDisplay {
  critter: Critter;
  screenX: number;
  screenY: number;
  canAssign: boolean;
  filter: 'walkers' | 'left' | 'right' | null;
}

/**
 * Debug game view: runs the fixed-tick loop, draws terrain, objects and
 * rigged critters, and turns pointer input into commands.
 */
export class GameView {
  world!: World;
  readonly sound = new SoundEngine();
  selected: Skill = 'digger';
  speed: Speed = 1;
  paused = false;
  /** Commands still to feed while watching a replay; null when the player is in control. */
  playback: Command[] | null = null;
  hovered: Critter | null = null;
  onChange: () => void = () => {};
  onHover: (info: HoverDisplay | null) => void = () => {};
  onFrame: () => void = () => {};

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
  private currentStyle: WorldLook | null = null;
  private currentFxAtlas: Atlas | null = null;
  /** Incremented whenever the terrain mask changes (dig, plank, load, rewind) so the minimap can cache its raster. */
  terrainVersion = 0;
  private loadToken = 0;
  private acc = 0;
  private renderTime = 0;
  private zoom = 1;
  private camX = 0;
  private camY = 0;
  private shakeTrauma = 0;
  private shakeSeed = 0;
  private resultSounded: World | null = null;
  private pointerClient: { x: number; y: number } | null = null;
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
    this.currentStyle = style;
    this.currentFxAtlas = fxAtlas;
    this.world = new World(level);
    this.playback = replay ? [...replay.commands].sort((a, b) => a.tick - b.tick) : null;
    this.acc = 0;
    this.paused = false;
    this.backdrop?.destroy();
    this.backdrop = new Backdrop(style.backdrop);
    this.app.stage.addChildAt(this.backdrop.container, 0);
    this.foreground?.destroy();
    this.foreground = style.foreground ? new Foreground(style.foreground) : null;
    if (this.foreground) this.app.stage.addChild(this.foreground.container);
    this.mountWorldViews();
    this.renderTime = 0;
    this.shakeTrauma = 0;
    this.resultSounded = null;
    this.hovered = null;
    this.onHover(null);
    this.sound.resetLevel();
    this.zoom = this.defaultZoom();
    this.camX = level.camera?.x ?? 0;
    this.camY = level.camera?.y ?? 0;
    this.clampCamera();
    this.onChange();
  }

  /** Rebuilds terrain, object, FX and rig views around `this.world` (used on load and rewind). */
  private mountWorldViews(): void {
    const style = this.currentStyle;
    const fxAtlas = this.currentFxAtlas;
    if (!style || !fxAtlas || !this.world) return;
    this.layer.removeChildren();
    for (const r of this.rigs.values()) r.root.destroy({ children: true });
    this.rigs.clear();
    this.terrainView?.destroy();
    this.terrainView = new TerrainRenderer(this.world.terrain, style);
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
    this.terrainVersion++;
  }

  /**
   * Instantly rewinds the level by `seconds` (default 5s) by deterministically replaying
   * the command log up to `tick - seconds * TICK_RATE`. Keeps camera position intact.
   */
  rewind(seconds = 5): boolean {
    if (!this.world || !this.level || this.playback || this.world.tick === 0) return false;
    const targetTick = Math.max(0, this.world.tick - Math.round(seconds * TICK_RATE));
    const wasEnded = !!this.world.result;
    this.world = replayToTick(this.level, this.world.log, targetTick);
    this.acc = 0;
    this.shakeTrauma = 0;
    this.resultSounded = null;
    this.hovered = null;
    this.onHover(null);
    if (wasEnded) this.paused = false;
    this.mountWorldViews();
    this.onChange();
    return true;
  }

  /** Visible level rectangle in sim pixels (for the minimap viewport frame). */
  getCameraRect(): { x: number; y: number; w: number; h: number } {
    return {
      x: this.camX,
      y: this.camY,
      w: this.app.screen.width / this.zoom,
      h: this.visibleH() / this.zoom,
    };
  }

  /** Centres the camera on a sim-pixel point (used when clicking/dragging the minimap). */
  centerCameraOn(worldX: number, worldY: number): void {
    if (!this.level) return;
    this.camX = worldX - this.app.screen.width / this.zoom / 2;
    this.camY = worldY - this.visibleH() / this.zoom / 2;
    this.clampCamera();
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
    this.drainWorldEvents();
    this.onChange();
    return ok;
  }

  // ---- loop -----------------------------------------------------------------

  private drainWorldEvents(): void {
    const w = this.world;
    if (!w) return;
    for (const e of w.drainEvents()) {
      this.fx?.event(e);
      if (e.type === 'sound' && e.name === 'saved') this.objects?.flareExit(e.x, e.y);
      else if (e.type === 'trap') this.objects?.snapTrap(e.object);
      const pos = this.eventPosition(e);
      const pan = pos ? ((pos.x - this.camX) * this.zoom / Math.max(1, this.app.screen.width)) * 2 - 1 : 0;
      const nearRock = e.type === 'carve' ? (this.fx?.isNearRock(e.x, e.y) ?? false) : false;
      this.sound.playEvent(e, pan, nearRock);
      if (e.type === 'explode') this.addShake(0.85, e.x, e.y, true);
      else if (e.type === 'trap' && pos) this.addShake(0.28, pos.x, pos.y, false);
      else if (e.type === 'sound' && e.name === 'splat') this.addShake(0.22, e.x, e.y, false);
    }
  }

  private eventPosition(e: SimEvent): { x: number; y: number } | null {
    if (e.type === 'trap') {
      const def = this.world.objects[e.object]?.def;
      return def ? { x: def.x + (def.type === 'trap' ? def.w * 0.5 : 0), y: def.y } : null;
    }
    return { x: e.x, y: e.y };
  }

  private addShake(amount: number, x: number, y: number, allowOffscreen: boolean): void {
    if (REDUCED_MOTION) return;
    const viewW = this.app.screen.width / this.zoom;
    const viewH = this.app.screen.height / this.zoom;
    const onScreen = x >= this.camX - 24 && x <= this.camX + viewW + 24 && y >= this.camY - 24 && y <= this.camY + viewH + 24;
    if (!onScreen && !allowOffscreen) return;
    const atten = onScreen ? 1 : 0.32;
    this.shakeTrauma = Math.min(1, this.shakeTrauma + amount * atten);
  }

  private frame(dtMs: number): void {
    this.panWithKeys(dtMs);
    const w = this.world;
    if (!w) return;
    const running = !this.paused && !w.result;
    this.sound.setAmbienceActive(running);
    if (running) {
      this.acc += Math.min(dtMs, 100) * this.speed;
      let steps = 0;
      while (this.acc >= TICK_MS && steps < MAX_STEPS_PER_FRAME && !w.result) {
        this.feedPlayback();
        w.step();
        this.drainWorldEvents();
        this.acc -= TICK_MS;
        steps++;
      }
      if (steps > 0) this.onChange();
    }
    if (w.result && this.resultSounded !== w) {
      this.resultSounded = w;
      this.sound.playUi(w.result.won ? 'win' : 'lose');
    }
    if (w.terrain.dirty) this.terrainVersion++;
    this.terrainView?.sync();
    const alpha = this.paused || w.result ? 1 : Math.min(1, this.acc / TICK_MS);
    // Effects run on game time, so they freeze with pause and speed up with fast-forward; they
    // keep playing after the level ends (the last critter's explosion ends it).
    const realDt = Math.min(dtMs, 100) / 1000;
    const fxDt = this.paused ? 0 : (Math.min(dtMs, 100) * this.speed) / 1000;
    this.renderTime += fxDt;
    if (this.pointerClient && !COARSE) {
      this.hovered = this.pickAt(this.pointerClient.x, this.pointerClient.y, false);
    }
    this.terrainView?.setTime(this.renderTime);
    this.objects?.update(w, fxDt);
    this.fx?.update(fxDt, { x: this.camX, y: this.camY, w: this.app.screen.width / this.zoom, h: this.app.screen.height / this.zoom });
    this.drawCritters(alpha);
    // Damped trauma-squared camera shake (purely visual; never drifts camX/camY).
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTrauma > 0) {
      this.shakeSeed += realDt * 46;
      const mag = this.shakeTrauma * this.shakeTrauma * 6.5;
      shakeX = Math.sin(this.shakeSeed * 1.7 + 0.3) * mag;
      shakeY = Math.cos(this.shakeSeed * 2.3 + 1.1) * mag * 0.8;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - realDt * 2.4);
    }
    this.layer.scale.set(this.zoom);
    this.layer.position.set(-this.camX * this.zoom + shakeX, -this.camY * this.zoom + shakeY);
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
    this.onFrame();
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
    let hoverInfo: HoverDisplay | null = null;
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
      if (c === this.hovered && !this.playback) {
        const canAssign = this.world.skills[this.selected] > 0 && c.canAssign(this.selected);
        const pulse = 0.78 + 0.22 * Math.sin(this.renderTime * 7);
        if (canAssign) {
          g.ellipse(x, y, BODY_HALF_W + 9, 5).stroke({ width: 3.5, color: 0x5ff0ff, alpha: 0.3 * pulse });
          g.ellipse(x, y, BODY_HALF_W + 7, 4).stroke({ width: 1.5, color: 0x9ef8ff, alpha: 0.96 });
          // Small pulsing overhead pointer chevron so the targeted critter pops out of dense crowds.
          const bob = Math.sin(this.renderTime * 8) * 1.4;
          const cy = y - BODY_H - 6 + bob;
          g.moveTo(x - 3.6, cy - 3.2).lineTo(x, cy + 0.8).lineTo(x + 3.6, cy - 3.2).closePath().fill({ color: 0x9ef8ff, alpha: 0.92 });
        } else {
          g.ellipse(x, y, BODY_HALF_W + 7, 4).stroke({ width: 1.3, color: 0xe6b578, alpha: 0.55 });
        }
        const rect = this.app.canvas.getBoundingClientRect();
        hoverInfo = {
          critter: c,
          screenX: rect.left + (x - this.camX) * this.zoom,
          screenY: rect.top + (y - BODY_H - 12 - this.camY) * this.zoom,
          canAssign,
          filter: this.activePickFilterLabel(),
        };
      }
    }
    this.onHover(hoverInfo);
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

  private activePickOpts(): { preferWalkers?: boolean; dir?: 1 | -1 } | undefined {
    const preferWalkers = this.keysDown.has('Shift');
    const dir = this.keysDown.has('q') || this.keysDown.has('Q') ? -1 : this.keysDown.has('e') || this.keysDown.has('E') ? 1 : undefined;
    return preferWalkers || dir ? { preferWalkers, dir } : undefined;
  }

  private activePickFilterLabel(): HoverDisplay['filter'] {
    if (this.keysDown.has('q') || this.keysDown.has('Q')) return 'left';
    if (this.keysDown.has('e') || this.keysDown.has('E')) return 'right';
    if (this.keysDown.has('Shift')) return 'walkers';
    return null;
  }

  private pickAt(clientX: number, clientY: number, touch: boolean): Critter | null {
    const p = this.toLevel(clientX, clientY);
    return this.world.pick(p.x, p.y, this.selected, touch ? Math.max(6, TOUCH_SLOP_PX / this.zoom) : 6, this.activePickOpts());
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
    const unlockAudio = () => this.sound.unlock();
    window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
    window.addEventListener('keydown', unlockAudio, { capture: true, passive: true });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerleave', () => {
      this.pointerClient = null;
      this.hovered = null;
    });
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
      if (this.world && e.pointerType !== 'touch') {
        this.pointerClient = { x: e.clientX, y: e.clientY };
        this.hovered = this.pickAt(e.clientX, e.clientY, false);
      }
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
