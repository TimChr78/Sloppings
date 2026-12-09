import { Application, Container, Graphics } from 'pixi.js';
import { BODY_H, BODY_HALF_W, TICK_MS } from '../sim/constants';
import type { Critter } from '../sim/critter';
import type { Command, CommandInput, LevelDef, Replay, Skill } from '../sim/level';
import { World } from '../sim/world';
import { Backdrop } from '../render/backdrop';
import { poseCritter } from '../render/critter-anims';
import { CritterRig, loadCritterAtlas, RIG_HEIGHT, setCritterDetail } from '../render/critter-rig';
import { TerrainRenderer } from '../render/terrain-renderer';
import { worldStyle } from '../render/world-styles';

/** Critter height on screen at default zoom, in CSS px, on a 1080 px tall viewport. */
const CRITTER_PX_AT_1080 = 80;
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
  private readonly objectsGfx = new Graphics();
  /** Hover rings, drawn over the critters. */
  private readonly crittersGfx = new Graphics();
  private readonly crittersLayer = new Container();
  /** One puppet per live critter, by critter id. */
  private readonly rigs = new Map<number, CritterRig>();
  private terrainView: TerrainRenderer | null = null;
  private backdrop: Backdrop | null = null;
  private loadToken = 0;
  private acc = 0;
  private zoom = 1;
  private camX = 0;
  private camY = 0;
  private level!: LevelDef;
  private keysDown = new Set<string>();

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
    const [style] = await Promise.all([worldStyle(level.world), loadCritterAtlas()]);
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
    this.layer.addChild(this.terrainView.container, this.objectsGfx, this.crittersLayer, this.crittersGfx);
    this.zoom = this.defaultZoom();
    this.camX = level.camera?.x ?? 0;
    this.camY = level.camera?.y ?? 0;
    this.clampCamera();
    this.onChange();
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
    if (!this.paused && !w.result) {
      this.acc += Math.min(dtMs, 100) * this.speed;
      let steps = 0;
      while (this.acc >= TICK_MS && steps < MAX_STEPS_PER_FRAME && !w.result) {
        this.feedPlayback();
        w.step();
        w.drainEvents(); // Phase 1: particles and audio consume these.
        this.acc -= TICK_MS;
        steps++;
      }
      if (steps > 0) this.onChange();
    }
    this.terrainView?.sync();
    const alpha = this.paused || w.result ? 1 : Math.min(1, this.acc / TICK_MS);
    this.drawObjects();
    this.drawCritters(alpha);
    this.layer.scale.set(this.zoom);
    this.layer.position.set(-this.camX * this.zoom, -this.camY * this.zoom);
    this.backdrop?.update({
      x: this.camX,
      y: this.camY,
      zoom: this.zoom,
      maxY: Math.max(0, this.level.height - this.app.screen.height / this.zoom),
      screenW: this.app.screen.width,
      screenH: this.app.screen.height,
    });
  }

  private feedPlayback(): void {
    const q = this.playback;
    if (!q) return;
    while (q.length > 0 && q[0].tick <= this.world.tick) this.world.apply(q.shift()!);
  }

  // ---- drawing ----------------------------------------------------------------

  private drawObjects(): void {
    const g = this.objectsGfx.clear();
    const now = performance.now() / 1000;
    for (const o of this.world.objects) {
      const d = o.def;
      switch (d.type) {
        case 'entrance':
          g.roundRect(d.x - 18, d.y - 46, 36, 16, 4).fill(0x6b4a2b).stroke({ width: 2, color: 0x3a2716 });
          break;
        case 'exit': {
          const cx = d.x + d.w / 2;
          const cy = d.y + d.h / 2 - 4;
          g.ellipse(cx, cy, d.w * 0.75, d.h * 0.8).fill({ color: 0x2f7bff, alpha: 0.35 });
          g.ellipse(cx, cy, d.w * 0.5 * (0.85 + 0.15 * Math.sin(now * 4)), d.h * 0.6).fill({ color: 0x8fd0ff, alpha: 0.8 });
          g.rect(d.x - 6, d.y - 10, 6, d.h + 10).fill(0x8a8f86);
          g.rect(d.x + d.w, d.y - 10, 6, d.h + 10).fill(0x8a8f86);
          break;
        }
        case 'water':
          g.rect(d.x, d.y, d.w, d.h).fill({ color: 0x3a8fd0, alpha: 0.7 });
          break;
        case 'fire':
          g.rect(d.x, d.y, d.w, d.h).fill({ color: 0xff7a1a, alpha: 0.7 });
          break;
        case 'trap':
          g.rect(d.x, d.y, d.w, d.h).fill({ color: o.busy > 0 ? 0x803030 : 0xd04040, alpha: 0.8 });
          break;
      }
    }
  }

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
      poseCritter(rig, { state: c.state, t: c.age + alpha, seed: c.id, fuse: c.fuse, climber: c.climber }, c.dir);
      if (c === this.hovered) {
        g.ellipse(x, y, BODY_HALF_W + 7, 4).stroke({ width: 1.5, color: 0x5ff0ff });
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
    return ((this.app.screen.height / 1080) * CRITTER_PX_AT_1080) / BODY_H;
  }

  private clampCamera(): void {
    if (!this.level) return;
    const base = this.defaultZoom();
    // Never zoom out past the point where the level is smaller than the screen.
    const fit = Math.max(this.app.screen.width / this.level.width, this.app.screen.height / this.level.height);
    this.zoom = Math.max(base * MIN_ZOOM_FACTOR, fit, Math.min(base * MAX_ZOOM_FACTOR, this.zoom));
    const viewW = this.app.screen.width / this.zoom;
    const viewH = this.app.screen.height / this.zoom;
    this.camX = Math.max(0, Math.min(this.level.width - viewW, this.camX));
    this.camY = Math.max(0, Math.min(this.level.height - viewH, this.camY));
  }

  private toLevel(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.app.canvas.getBoundingClientRect();
    return { x: this.camX + (clientX - r.left) / this.zoom, y: this.camY + (clientY - r.top) / this.zoom };
  }

  private bindInput(canvas: HTMLCanvasElement): void {
    let drag: { x: number; y: number; camX: number; camY: number; moved: boolean; button: number } | null = null;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, camX: this.camX, camY: this.camY, moved: false, button: e.button };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > 6) drag.moved = true;
        if (drag.moved) {
          this.camX = drag.camX - dx / this.zoom;
          this.camY = drag.camY - dy / this.zoom;
          this.clampCamera();
        }
      }
      if (this.world) {
        const p = this.toLevel(e.clientX, e.clientY);
        this.hovered = this.world.pick(p.x, p.y, this.selected);
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      const d = drag;
      drag = null;
      if (!d || d.moved || d.button !== 0 || !this.world) return;
      const p = this.toLevel(e.clientX, e.clientY);
      const c = this.world.pick(p.x, p.y, this.selected);
      if (c) this.command({ type: 'assign', critter: c.id, skill: this.selected });
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const before = this.toLevel(e.clientX, e.clientY);
        this.zoom *= Math.exp(-e.deltaY * 0.0015);
        this.clampCamera();
        const after = this.toLevel(e.clientX, e.clientY);
        this.camX += before.x - after.x;
        this.camY += before.y - after.y;
        this.clampCamera();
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
