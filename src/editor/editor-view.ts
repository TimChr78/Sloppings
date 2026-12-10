import { Application, Container, Graphics, Text } from 'pixi.js';
import { buildTerrain, type LevelDef } from '../sim/level';
import { MAT } from '../sim/materials';
import { Terrain } from '../sim/terrain';
import type { World } from '../sim/world';
import { Backdrop } from '../render/backdrop';
import { LevelObjectsView } from '../render/level-objects';
import { TerrainRenderer } from '../render/terrain-renderer';
import type { WorldLook } from '../render/world-styles';
import { HANDLES, handlePoint, objectBounds, opBounds, type Box, type Selection } from './shapes';

/** The game's default zoom at 1080p: the start-view frame shows what a player first sees there. */
export const GAME_ZOOM_1080 = 80 / 24;
export const START_VIEW = { w: 1920 / GAME_ZOOM_1080, h: 1080 / GAME_ZOOM_1080 };

const MAT_COLOR: Record<string, number> = {
  soil: 0xc08a4a,
  rock: 0xb8b8b8,
  steel: 0x7fa6d8,
  plank: 0xe0c070,
  'oneway-left': 0xc9a0ff,
  'oneway-right': 0xc9a0ff,
};
const OBJ_COLOR: Record<string, number> = { entrance: 0xffe066, exit: 0x7be07b, water: 0x4fb3ff, fire: 0xff8a3a, trap: 0xff5a5a };
const SEL = 0x5ff0ff;

/** Overlay state the editor passes in each frame. */
export interface Overlay {
  selection: Selection | null;
  hover: Selection | null;
  /** Shape being drawn: a box (rect, ellipse, area) or polygon points plus the cursor. */
  draft?: { kind: 'rect' | 'ellipse' | 'area'; box: Box } | { kind: 'poly'; points: [number, number][]; cursor: [number, number] };
  outlines: boolean;
  grid: number;
  decorBox: (index: number) => Box | null;
}

/**
 * The editor's canvas: the level drawn with the game's own renderers (backdrop,
 * terrain, objects, decorations), plus outlines, handles and the start view on top.
 */
export class EditorView {
  readonly app: Application;
  zoom = 2;
  camX = 0;
  camY = 0;
  private readonly world = new Container();
  private readonly overlay = new Graphics();
  private readonly labels = new Container();
  private backdrop: Backdrop;
  private terrain: Terrain | null = null;
  private terrainView: TerrainRenderer | null = null;
  private objects: LevelObjectsView | null = null;
  private level: LevelDef | null = null;
  private time = 0;

  private constructor(
    app: Application,
    private readonly look: WorldLook,
  ) {
    this.app = app;
    this.backdrop = new Backdrop(look.backdrop);
    app.stage.addChild(this.backdrop.container, this.world, this.overlay, this.labels);
  }

  static async create(parent: HTMLElement, look: WorldLook): Promise<EditorView> {
    const app = new Application();
    await app.init({
      resizeTo: parent,
      background: '#16241d',
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: 'webgl',
    });
    parent.appendChild(app.canvas);
    return new EditorView(app, look);
  }

  /** Redraws the level after an edit. Terrain is re-rasterised and only the changed area re-packed. */
  setLevel(level: LevelDef, what: { terrain?: boolean; objects?: boolean } = { terrain: true, objects: true }): void {
    this.level = level;
    if (what.terrain) this.syncTerrain(level);
    if (what.objects || !this.objects) {
      this.objects?.destroy();
      // The objects view reads only the level, its objects and (for traps) critters.
      const fake = { level, objects: level.objects.map((def) => ({ def, busy: 0 })), critters: [] } as unknown as World;
      this.objects = new LevelObjectsView(this.look.objects, fake, this.look);
      this.objects.update(fake, 0);
      this.fakeWorld = fake;
    }
    this.restack();
  }

  private fakeWorld: World | null = null;

  private syncTerrain(level: LevelDef): void {
    let next: Terrain;
    try {
      next = buildTerrain(level);
    } catch {
      return; // an invalid material: keep the last good terrain, validation reports it
    }
    const t = this.terrain;
    if (!t || t.width !== next.width || t.height !== next.height || !this.terrainView) {
      this.terrainView?.destroy();
      this.terrain = next;
      this.terrainView = new TerrainRenderer(next, this.look);
      return;
    }
    // Copy the new mask in and mark the bounding box of what differs.
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    const w = t.width;
    for (let i = 0; i < t.mat.length; i++) {
      if (t.mat[i] !== next.mat[i] || t.orig[i] !== next.orig[i]) {
        const x = i % w;
        const y = (i - x) / w;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) return;
    t.mat.set(next.mat);
    t.orig.set(next.orig);
    t.markDirty(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    this.terrainView.sync();
  }

  private restack(): void {
    this.world.removeChildren();
    if (this.objects && this.terrainView) {
      this.world.addChild(
        this.objects.back,
        this.terrainView.container,
        this.objects.front,
        this.objects.terrainTrim,
        this.objects.hazards,
        this.objects.decorFront,
        this.objects.lights,
      );
    }
  }

  /** Screen px → level px. */
  toLevel(clientX: number, clientY: number): [number, number] {
    const r = this.app.canvas.getBoundingClientRect();
    return [this.camX + (clientX - r.left) / this.zoom, this.camY + (clientY - r.top) / this.zoom];
  }

  zoomAt(clientX: number, clientY: number, factor: number): void {
    const [bx, by] = this.toLevel(clientX, clientY);
    this.zoom = Math.max(0.2, Math.min(12, this.zoom * factor));
    const [ax, ay] = this.toLevel(clientX, clientY);
    this.camX += bx - ax;
    this.camY += by - ay;
  }

  /** Fits the whole level on screen. */
  fit(): void {
    if (!this.level) return;
    const { width: sw, height: sh } = this.app.screen;
    this.zoom = Math.min(sw / (this.level.width + 80), sh / (this.level.height + 80));
    this.camX = (this.level.width - sw / this.zoom) / 2;
    this.camY = (this.level.height - sh / this.zoom) / 2;
  }

  /** Per frame: camera, animation, overlay. */
  draw(o: Overlay, dt: number): void {
    const level = this.level;
    if (!level) return;
    this.time += dt;
    const z = this.zoom;
    this.world.scale.set(z);
    this.world.position.set(-this.camX * z, -this.camY * z);
    this.overlay.scale.set(z);
    this.overlay.position.set(-this.camX * z, -this.camY * z);
    this.labels.position.set(-this.camX * z, -this.camY * z);
    const { width: sw, height: sh } = this.app.screen;
    this.backdrop.update({ x: this.camX, y: this.camY, zoom: z, maxY: Math.max(0, level.height - sh / z), screenW: sw, screenH: sh }, dt);
    this.terrainView?.setTime(this.time);
    if (this.fakeWorld) this.objects?.update(this.fakeWorld, dt);

    const g = this.overlay.clear();
    const px = 1 / z; // one screen px in level px
    // Outside the level: dim it, so the level's edges read clearly.
    const far = 1e5;
    g.rect(-far, -far, far * 2, far).rect(-far, level.height, far * 2, far).rect(-far, 0, far, level.height).rect(level.width, 0, far, level.height).fill({ color: 0x000000, alpha: 0.45 });
    g.rect(0, 0, level.width, level.height).stroke({ width: px, color: 0xffffff, alpha: 0.5 });

    if (o.grid > 0 && o.grid * z >= 6) {
      const step = o.grid * Math.ceil(8 / (o.grid * z)); // keep lines at least 8 screen px apart
      const vx0 = Math.max(0, Math.floor(this.camX / step) * step);
      const vy0 = Math.max(0, Math.floor(this.camY / step) * step);
      const vx1 = Math.min(level.width, this.camX + sw / z);
      const vy1 = Math.min(level.height, this.camY + sh / z);
      for (let x = vx0; x <= vx1; x += step) g.moveTo(x, Math.max(0, this.camY)).lineTo(x, vy1);
      for (let y = vy0; y <= vy1; y += step) g.moveTo(Math.max(0, this.camX), y).lineTo(vx1, y);
      g.stroke({ width: px, color: 0xffffff, alpha: 0.06 });
    }

    // Start view: what a player sees first at 1080p.
    const cam = level.camera ?? { x: 0, y: 0 };
    const camBox = { x: cam.x, y: cam.y, w: START_VIEW.w, h: START_VIEW.h };
    this.dashed(g, camBox, px, 0xffffff, o.selection?.kind === 'camera' ? 1 : o.hover?.kind === 'camera' ? 0.8 : 0.45);

    const outline = (sel: Selection, box: Box | null, color: number, shapeOnly?: () => void) => {
      const selected = same(sel, o.selection);
      const hovered = same(sel, o.hover);
      if (!selected && !hovered && !o.outlines) return;
      const alpha = selected ? 1 : hovered ? 0.9 : 0.4;
      const width = (selected ? 2 : 1) * px;
      if (shapeOnly) {
        shapeOnly();
        g.stroke({ width, color: selected ? SEL : color, alpha });
      } else if (box) g.rect(box.x, box.y, box.w, box.h).stroke({ width, color: selected ? SEL : color, alpha });
    };

    level.terrain.forEach((op, i) => {
      const color = op.erase ? 0xff6060 : (MAT_COLOR[op.mat] ?? 0xffffff);
      outline({ kind: 'op', index: i }, null, color, () => {
        if (op.op === 'rect') g.rect(op.x, op.y, op.w, op.h);
        else if (op.op === 'ellipse') g.ellipse(op.cx, op.cy, op.rx, op.ry);
        else g.poly(op.points.flat(), true);
      });
    });
    level.objects.forEach((obj, i) => {
      const b = objectBounds(obj);
      outline({ kind: 'object', index: i }, b, OBJ_COLOR[obj.type] ?? 0xffffff);
      if (obj.type === 'entrance') g.circle(obj.x, obj.y, 3 * px).fill({ color: OBJ_COLOR.entrance });
    });
    (level.decor ?? []).forEach((_, i) => {
      const sel: Selection = { kind: 'decor', index: i };
      if (same(sel, o.selection) || same(sel, o.hover)) outline(sel, o.decorBox(i), 0xffffff);
    });

    // Handles on the selection.
    const s = o.selection;
    if (s) {
      const box = this.selectionBox(s, o);
      if (box && !(s.kind === 'object' && level.objects[s.index]?.type === 'entrance') && s.kind !== 'camera') {
        const hs = 4 * px;
        for (const h of HANDLES) {
          const [hx, hy] = handlePoint(box, h);
          g.rect(hx - hs, hy - hs, hs * 2, hs * 2);
        }
        g.fill({ color: 0x0e181e }).stroke({ width: 1.5 * px, color: SEL });
      }
      if (s.kind === 'op') {
        const op = level.terrain[s.index];
        if (op?.op === 'poly') {
          for (const [x, y] of op.points) g.circle(x, y, 4.5 * px);
          g.fill({ color: SEL }).stroke({ width: px, color: 0x0e181e });
        }
      }
    }

    // Shape being drawn.
    const d = o.draft;
    if (d) {
      if (d.kind === 'poly') {
        g.poly([...d.points.flat(), ...d.cursor], false).stroke({ width: 1.5 * px, color: SEL });
        for (const [x, y] of d.points) g.circle(x, y, 3.5 * px);
        g.fill({ color: SEL });
      } else if (d.kind === 'ellipse') {
        g.ellipse(d.box.x + d.box.w / 2, d.box.y + d.box.h / 2, d.box.w / 2, d.box.h / 2).stroke({ width: 1.5 * px, color: SEL });
      } else {
        g.rect(d.box.x, d.box.y, d.box.w, d.box.h).stroke({ width: 1.5 * px, color: SEL });
      }
    }
    this.drawLabels(camBox, px);
  }

  private camLabel: Text | null = null;

  private drawLabels(camBox: Box, px: number): void {
    if (!this.camLabel) {
      this.camLabel = new Text({ text: 'Start view (1080p)', style: { fontFamily: 'system-ui, sans-serif', fontSize: 12, fill: 0xffffff } });
      this.camLabel.alpha = 0.7;
      this.labels.addChild(this.camLabel);
    }
    this.camLabel.position.set((camBox.x + 4 * px) * this.zoom, (camBox.y + 3 * px) * this.zoom);
  }

  selectionBox(s: Selection, o: Pick<Overlay, 'decorBox'>): Box | null {
    const level = this.level;
    if (!level) return null;
    switch (s.kind) {
      case 'op':
        return level.terrain[s.index] ? opBounds(level.terrain[s.index]) : null;
      case 'object':
        return level.objects[s.index] ? objectBounds(level.objects[s.index]) : null;
      case 'decor':
        return o.decorBox(s.index);
      case 'camera': {
        const c = level.camera ?? { x: 0, y: 0 };
        return { x: c.x, y: c.y, w: START_VIEW.w, h: START_VIEW.h };
      }
    }
  }

  private dashed(g: Graphics, b: Box, px: number, color: number, alpha: number): void {
    const dash = 8 * px;
    const edge = (x0: number, y0: number, x1: number, y1: number) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      for (let t = 0; t < len; t += dash * 2) {
        const a = t / len;
        const b2 = Math.min(1, (t + dash) / len);
        g.moveTo(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a).lineTo(x0 + (x1 - x0) * b2, y0 + (y1 - y0) * b2);
      }
    };
    edge(b.x, b.y, b.x + b.w, b.y);
    edge(b.x + b.w, b.y, b.x + b.w, b.y + b.h);
    edge(b.x + b.w, b.y + b.h, b.x, b.y + b.h);
    edge(b.x, b.y + b.h, b.x, b.y);
    g.stroke({ width: 1.5 * px, color, alpha });
  }

  /** Whether the level pixel is solid in what's drawn (for placing things on the ground). */
  solidAt(x: number, y: number): boolean {
    const t = this.terrain;
    if (!t) return false;
    const xi = Math.round(x);
    const yi = Math.round(y);
    return xi >= 0 && yi >= 0 && xi < t.width && yi < t.height && t.mat[yi * t.width + xi] !== MAT.AIR;
  }
}

export function same(a: Selection | null | undefined, b: Selection | null | undefined): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  return a.kind === 'camera' || (a as { index: number }).index === (b as { index: number }).index;
}
