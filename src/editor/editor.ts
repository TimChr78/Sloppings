import { SKILLS, type Decor, type LevelDef, type LevelObject, type Replay, type TerrainOp } from '../sim/level';
import { worldStyle, type WorldLook } from '../render/world-styles';
import { EditorView, same, START_VIEW } from './editor-view';
import { formatLevel } from './format';
import {
  decorBounds,
  fitObject,
  fitOp,
  HANDLES,
  handlePoint,
  hitOp,
  moveObject,
  moveOp,
  objectBounds,
  resizeBox,
  segmentDist2,
  type Box,
  type Handle,
  type Selection,
} from './shapes';
import { ID_PATTERN, validateLevel, type Issue } from './validate';
import { formatSolution, PLAYTEST_KEY, SOLUTION_KEY, verify, type PlaytestMessage, type SolutionMessage, type Verdict } from './verify';
import './editor.css';

type Tool = 'select' | 'rect' | 'ellipse' | 'poly' | 'entrance' | 'exit' | 'water' | 'fire' | 'trap' | 'decor';

const TOOLS: { tool: Tool; label: string; key?: string; group: 'shape' | 'object' }[] = [
  { tool: 'select', label: 'Select', key: 'v', group: 'shape' },
  { tool: 'rect', label: 'Rectangle', key: 'r', group: 'shape' },
  { tool: 'ellipse', label: 'Ellipse', key: 'e', group: 'shape' },
  { tool: 'poly', label: 'Polygon', key: 'p', group: 'shape' },
  { tool: 'entrance', label: 'Entrance', group: 'object' },
  { tool: 'exit', label: 'Exit', group: 'object' },
  { tool: 'water', label: 'Water', group: 'object' },
  { tool: 'fire', label: 'Fire', group: 'object' },
  { tool: 'trap', label: 'Trap', group: 'object' },
  { tool: 'decor', label: 'Decoration', group: 'object' },
];
const MATERIALS = ['soil', 'rock', 'steel', 'plank', 'oneway-left', 'oneway-right'];
/** Size of an area object placed with a click (sim px). */
const AREA_DEFAULT: Record<string, [number, number]> = { exit: [24, 28], water: [120, 36], fire: [80, 24], trap: [24, 20] };
const DRAFT_KEY = 'critter-explorer.editor.draft.v1';
/** Decorations are drawn at this many sim px per art px unless given a height (as in level-objects). */
const DECOR_SCALE = 0.1;
const HANDLE_PX = 7;

interface Draft {
  level: LevelDef;
  /** The level as last saved or opened, to show unsaved changes. */
  savedText: string;
  /** The winning run recorded by play-testing, if any. */
  solution?: Replay | null;
}

interface Library {
  levels: LevelDef[];
  solutions: Record<string, Replay>;
}

interface DragState {
  kind: 'move' | 'resize' | 'vertex' | 'pan' | 'create';
  start: [number, number];
  /** The level before the drag, which every drag frame edits afresh. */
  before: LevelDef;
  beforeText: string;
  handle?: Handle;
  vertex?: number;
  box?: Box;
  camX?: number;
  camY?: number;
  clientX?: number;
  clientY?: number;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** A small starter level: walls, a floor, an entrance above it and an exit on it. */
export function newLevel(id = 'custom-01'): LevelDef {
  return {
    id,
    name: 'New level',
    world: 'forest',
    tier: 'sprout',
    width: 1200,
    height: 560,
    seed: 1,
    total: 10,
    required: 8,
    releaseRate: 50,
    timeLimit: 180,
    skills: { digger: 2 },
    terrain: [
      { op: 'rect', mat: 'steel', x: 0, y: 0, w: 24, h: 480 },
      { op: 'rect', mat: 'steel', x: 1176, y: 0, w: 24, h: 480 },
      { op: 'rect', mat: 'rock', x: 0, y: 480, w: 1200, h: 80 },
      { op: 'rect', mat: 'soil', x: 24, y: 400, w: 1152, h: 80 },
    ],
    objects: [
      { type: 'entrance', x: 300, y: 340 },
      { type: 'exit', x: 888, y: 372, w: 24, h: 28 },
    ],
    camera: { x: 0, y: 236 },
    decor: [],
  };
}

export async function bootEditor(root: HTMLElement): Promise<void> {
  const look = await worldStyle('forest');
  document.body.classList.add('editing');
  root.innerHTML = `
    <div class="ed-top"></div>
    <div class="ed-tools"></div>
    <div class="ed-canvas"></div>
    <div class="ed-panel"></div>
    <div class="ed-status"></div>`;
  const view = await EditorView.create(root.querySelector('.ed-canvas')!, look);
  new Editor(root, view, look, await loadLibrary());
}

/**
 * The levels to open. In development they come from the dev server, so this page never imports
 * the level files and saving one doesn't hot-reload the editor; a build uses the bundled ones.
 */
async function loadLibrary(): Promise<Library> {
  if (import.meta.env.DEV) {
    const res = await fetch('/__editor/levels');
    if (res.ok) return (await res.json()) as Library;
  }
  const { LEVELS, SOLUTIONS } = await import('../sim/levels');
  return { levels: LEVELS, solutions: SOLUTIONS };
}

class Editor {
  private level: LevelDef;
  private savedText: string;
  private selection: Selection | null = null;
  private hover: Selection | null = null;
  private tool: Tool = 'select';
  private material = 'soil';
  private erase = false;
  private decorName: string;
  private snap = 4;
  private outlines = true;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private drag: DragState | null = null;
  private polyPoints: [number, number][] = [];
  private cursor: [number, number] = [0, 0];
  private spaceDown = false;
  private issues: Issue[] = [];
  private readonly decorNames: string[];
  private readonly levels: LevelDef[];
  private readonly solutions: Record<string, Replay>;
  private solution: Replay | null = null;
  private verdict: Verdict = verify(newLevel(), null);
  private verifyTimer = 0;
  private readonly top: HTMLElement;
  private readonly tools: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly status: HTMLElement;

  constructor(
    root: HTMLElement,
    private readonly view: EditorView,
    private readonly look: WorldLook,
    library: Library,
  ) {
    this.levels = library.levels;
    this.solutions = library.solutions;
    this.top = root.querySelector('.ed-top')!;
    this.tools = root.querySelector('.ed-tools')!;
    this.panel = root.querySelector('.ed-panel')!;
    this.status = root.querySelector('.ed-status')!;
    this.decorNames = look.objects.list('decor-').map((n) => n.slice('decor-'.length));
    this.decorName = this.decorNames[0] ?? 'fern';

    // ?edit=<id> opens a bundled level; plain ?edit restores the draft (or starts a new level).
    const wanted = new URL(location.href).searchParams.get('edit');
    const bundled = wanted ? this.levels.find((l) => l.id === wanted) : undefined;
    const draft = this.loadDraft();
    if (bundled) {
      this.level = clone(bundled);
      this.savedText = formatLevel(bundled);
      this.solution = this.solutions[bundled.id] ?? null;
    } else if (draft) {
      this.level = draft.level;
      this.savedText = draft.savedText;
      this.solution = draft.solution ?? null;
    } else {
      this.level = newLevel();
      // An untouched new level has nothing to lose: only changes to it count as unsaved.
      this.savedText = formatLevel(this.level);
    }

    this.buildTop();
    this.buildTools();
    this.view.setLevel(this.level);
    this.view.fit();
    this.changed({ terrain: false, objects: false });
    this.bindInput();
    this.listenForSolutions();
    view.app.ticker.add((t) => this.frame(t.deltaMS / 1000));
  }

  // ---- play-testing -------------------------------------------------------------

  /** Opens the level as it is now in the game, in a second tab that is reused on later plays. */
  private play(): void {
    const errors = this.issues.filter((i) => i.severity === 'error');
    if (errors.length) return alert(`Fix these first:\n\n${errors.map((e) => '• ' + e.message).join('\n')}`);
    try {
      localStorage.setItem(PLAYTEST_KEY, JSON.stringify({ level: this.level } satisfies PlaytestMessage));
    } catch {
      return alert("Can't play-test: this browser blocks local storage.");
    }
    window.open('./?play=draft', 'critter-playtest');
  }

  /** A win in the play-test tab arrives as a storage event: keep it as the level's solution. */
  private listenForSolutions(): void {
    window.addEventListener('storage', (e) => {
      if (e.key !== SOLUTION_KEY || !e.newValue) return;
      const msg = JSON.parse(e.newValue) as SolutionMessage;
      if (msg.id !== this.level.id) return;
      this.solution = msg.replay;
      this.changed({ terrain: false, objects: false });
      this.verifyNow();
      this.flash(this.verdict.status === 'won' ? 'Solution recorded: the level is verified' : 'Solution recorded, but the level changed since');
    });
  }

  /** Re-checks the solution against the current level (debounced: replaying takes a moment). */
  private scheduleVerify(): void {
    clearTimeout(this.verifyTimer);
    this.verifyTimer = window.setTimeout(() => this.verifyNow(), 350);
  }

  private verifyNow(): void {
    clearTimeout(this.verifyTimer);
    this.verdict = verify(this.level, this.solution);
    this.refreshTop();
    this.buildPanel();
  }

  // ---- state ------------------------------------------------------------------

  private loadDraft(): Draft | null {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      return raw ? (JSON.parse(raw) as Draft) : null;
    } catch {
      return null;
    }
  }

  private saveDraft(): void {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ level: this.level, savedText: this.savedText, solution: this.solution } satisfies Draft));
    } catch {
      // Storage full or blocked: the level is still in memory.
    }
  }

  /** Records the state before an edit, for undo. */
  private checkpoint(text = JSON.stringify(this.level)): void {
    if (this.undoStack[this.undoStack.length - 1] === text) return;
    this.undoStack.push(text);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Applies an edit as one undo step. */
  private edit(fn: (l: LevelDef) => void, what?: { terrain?: boolean; objects?: boolean }): void {
    this.checkpoint();
    fn(this.level);
    this.changed(what);
  }

  /** After any change: redraw, validate, refresh the panels, autosave. */
  private changed(what: { terrain?: boolean; objects?: boolean } = { terrain: true, objects: true }): void {
    if (what.terrain || what.objects) this.view.setLevel(this.level, what);
    this.issues = validateLevel(this.level, this.decorNames);
    if (this.selection && !this.selectionExists(this.selection)) this.selection = null;
    this.buildPanel();
    this.refreshTop();
    this.saveDraft();
    this.scheduleVerify();
  }

  private selectionExists(s: Selection): boolean {
    if (s.kind === 'camera') return true;
    const list = s.kind === 'op' ? this.level.terrain : s.kind === 'object' ? this.level.objects : (this.level.decor ?? []);
    return s.index >= 0 && s.index < list.length;
  }

  private undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(JSON.stringify(this.level));
    this.level = JSON.parse(prev) as LevelDef;
    this.changed();
  }

  private redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(JSON.stringify(this.level));
    this.level = JSON.parse(next) as LevelDef;
    this.changed();
  }

  private select(s: Selection | null): void {
    this.selection = s;
    this.buildPanel();
  }

  private open(level: LevelDef | null): void {
    if (this.dirty() && !confirm('Discard unsaved changes to this level?')) return this.refreshTop();
    this.checkpoint();
    this.level = level ? clone(level) : newLevel(this.freeId());
    this.savedText = formatLevel(this.level);
    this.solution = level ? (this.solutions[level.id] ?? null) : null;
    this.selection = null;
    const url = new URL(location.href);
    url.searchParams.set('edit', level ? level.id : '');
    history.replaceState(null, '', url);
    this.changed();
    this.view.fit();
  }

  private freeId(): string {
    for (let i = 1; ; i++) {
      const id = `custom-${String(i).padStart(2, '0')}`;
      if (!this.levels.some((l) => l.id === id)) return id;
    }
  }

  private dirty(): boolean {
    return formatLevel(this.level) !== this.savedText;
  }

  // ---- geometry helpers ---------------------------------------------------------

  private snapV(v: number): number {
    const s = this.snap;
    return s > 0 ? Math.round(v / s) * s : Math.round(v);
  }

  private decorBox(i: number): Box | null {
    const d = this.level.decor?.[i];
    if (!d) return null;
    const frame = `decor-${d.name}`;
    if (!this.look.objects.has(frame)) return { x: d.x - 10, y: d.y - 20, w: 20, h: 20 };
    const a = this.look.objects.art(frame);
    return decorBounds(d, a.w / a.h, a.h * DECOR_SCALE);
  }

  /** Topmost thing under a level point: objects, then decorations, then shapes (last drawn first). */
  private hitTest(x: number, y: number): Selection | null {
    const objs = this.level.objects;
    for (let i = objs.length - 1; i >= 0; i--) {
      const b = objectBounds(objs[i]);
      if (inBox(b, x, y, 2 / this.view.zoom)) return { kind: 'object', index: i };
    }
    const decor = this.level.decor ?? [];
    for (let i = decor.length - 1; i >= 0; i--) {
      const b = this.decorBox(i);
      if (b && inBox(b, x, y, 0)) return { kind: 'decor', index: i };
    }
    // The start-view frame is grabbed by its edge, so it doesn't cover everything inside it.
    const cam = this.level.camera ?? { x: 0, y: 0 };
    const tol = 6 / this.view.zoom;
    const camBox = { x: cam.x, y: cam.y, w: START_VIEW.w, h: START_VIEW.h };
    if (inBox(camBox, x, y, tol) && !inBox({ x: cam.x + tol, y: cam.y + tol, w: camBox.w - tol * 2, h: camBox.h - tol * 2 }, x, y, 0)) return { kind: 'camera' };
    const ops = this.level.terrain;
    for (let i = ops.length - 1; i >= 0; i--) if (hitOp(ops[i], x, y)) return { kind: 'op', index: i };
    return null;
  }

  /** A resize handle of the selection under a level point. */
  private handleAt(x: number, y: number): Handle | null {
    const s = this.selection;
    if (!s || s.kind === 'camera') return null;
    if (s.kind === 'object' && this.level.objects[s.index]?.type === 'entrance') return null;
    const box = this.view.selectionBox(s, { decorBox: (i) => this.decorBox(i) });
    if (!box) return null;
    const tol = HANDLE_PX / this.view.zoom;
    for (const h of HANDLES) {
      const [hx, hy] = handlePoint(box, h);
      if (Math.abs(hx - x) <= tol && Math.abs(hy - y) <= tol) return h;
    }
    return null;
  }

  /** A vertex of the selected polygon under a level point. */
  private vertexAt(x: number, y: number): number {
    const s = this.selection;
    const op = s?.kind === 'op' ? this.level.terrain[s.index] : null;
    if (op?.op !== 'poly') return -1;
    const tol = HANDLE_PX / this.view.zoom;
    return op.points.findIndex(([px, py]) => Math.hypot(px - x, py - y) <= tol);
  }

  /** Where something placed at (x, y) should stand: on the first ground at or below it, if near. */
  private ground(x: number, y: number, reach = 48): number {
    for (let dy = 0; dy <= reach; dy++) if (this.view.solidAt(x, y + dy)) return y + dy;
    return y;
  }

  // ---- input --------------------------------------------------------------------

  private bindInput(): void {
    const canvas = this.view.app.canvas;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('dblclick', (e) => this.onDoubleClick(e));
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        // Pinch on a trackpad (ctrl) and the mouse wheel zoom; a two-finger trackpad swipe pans.
        if (e.ctrlKey || Math.abs(e.deltaX) < 1e-3) this.view.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
        else (this.view.camX += e.deltaX / this.view.zoom), (this.view.camY += e.deltaY / this.view.zoom);
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => {
      if (e.key === ' ') this.spaceDown = false;
    });
    window.addEventListener('beforeunload', (e) => {
      if (this.dirty()) e.preventDefault();
    });
  }

  private onDown(e: PointerEvent): void {
    const canvas = this.view.app.canvas;
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = this.view.toLevel(e.clientX, e.clientY);
    const base = { start: [x, y] as [number, number], before: clone(this.level), beforeText: JSON.stringify(this.level) };
    if (e.button === 1 || e.button === 2 || this.spaceDown) {
      this.drag = { kind: 'pan', ...base, camX: this.view.camX, camY: this.view.camY, clientX: e.clientX, clientY: e.clientY };
      return;
    }
    if (e.button !== 0) return;
    const sx = this.snapV(x);
    const sy = this.snapV(y);

    switch (this.tool) {
      case 'select': {
        const v = this.vertexAt(x, y);
        if (v >= 0 && e.altKey) {
          const s = this.selection as { index: number };
          const op = this.level.terrain[s.index] as Extract<TerrainOp, { op: 'poly' }>;
          if (op.points.length > 3) this.edit((l) => (l.terrain[s.index] as typeof op).points.splice(v, 1), { terrain: true });
          return;
        }
        if (v >= 0) return void (this.drag = { kind: 'vertex', ...base, vertex: v });
        const h = this.handleAt(x, y);
        if (h) {
          const box = this.view.selectionBox(this.selection!, { decorBox: (i) => this.decorBox(i) })!;
          return void (this.drag = { kind: 'resize', ...base, handle: h, box });
        }
        const hit = this.hitTest(x, y);
        this.select(hit);
        if (hit) this.drag = { kind: 'move', ...base };
        else this.drag = { kind: 'pan', ...base, camX: this.view.camX, camY: this.view.camY, clientX: e.clientX, clientY: e.clientY };
        return;
      }
      case 'poly': {
        const first = this.polyPoints[0];
        if (first && this.polyPoints.length >= 3 && Math.hypot(first[0] - x, first[1] - y) <= HANDLE_PX / this.view.zoom) return this.finishPoly();
        this.polyPoints.push([sx, sy]);
        return;
      }
      case 'entrance': {
        this.edit((l) => l.objects.push({ type: 'entrance', x: sx, y: sy }), { objects: true });
        return this.afterCreate({ kind: 'object', index: this.level.objects.length - 1 });
      }
      case 'decor': {
        const gy = this.ground(sx, sy);
        this.edit((l) => (l.decor ??= []).push({ name: this.decorName, x: sx, y: gy }), { objects: true });
        return this.afterCreate({ kind: 'decor', index: (this.level.decor?.length ?? 1) - 1 });
      }
      default:
        // Rectangles, ellipses and areas are dragged out; an area placed with a click gets a default size.
        this.drag = { kind: 'create', ...base, start: [sx, sy] };
    }
  }

  private onMove(e: PointerEvent): void {
    const [x, y] = this.view.toLevel(e.clientX, e.clientY);
    this.cursor = [this.snapV(x), this.snapV(y)];
    const d = this.drag;
    if (!d) {
      this.hover = this.tool === 'select' ? this.hitTest(x, y) : null;
      const canvas = this.view.app.canvas;
      const vertex = this.tool === 'select' && this.vertexAt(x, y) >= 0;
      const handle = this.tool === 'select' && this.handleAt(x, y);
      canvas.style.cursor = this.spaceDown ? 'grab' : vertex ? 'pointer' : handle ? cursorFor(handle) : this.tool !== 'select' ? 'crosshair' : this.hover ? 'move' : 'default';
      return this.updateStatus(x, y);
    }
    const free = e.altKey; // Alt: no snapping while dragging
    const snap = (v: number) => (free ? Math.round(v) : this.snapV(v));
    const dx = snap(x - d.start[0]);
    const dy = snap(y - d.start[1]);
    switch (d.kind) {
      case 'pan':
        this.view.camX = d.camX! - (e.clientX - d.clientX!) / this.view.zoom;
        this.view.camY = d.camY! - (e.clientY - d.clientY!) / this.view.zoom;
        return;
      case 'move':
        this.level = clone(d.before);
        this.applyMove(this.selection!, dx, dy);
        return this.live(this.selection!);
      case 'resize':
        this.level = clone(d.before);
        this.applyResize(this.selection!, resizeBox(d.box!, d.handle!, snap(x), snap(y), 2));
        return this.live(this.selection!);
      case 'vertex': {
        this.level = clone(d.before);
        const s = this.selection as { index: number };
        (this.level.terrain[s.index] as Extract<TerrainOp, { op: 'poly' }>).points[d.vertex!] = [snap(x), snap(y)];
        return this.live(this.selection!);
      }
      case 'create':
        return;
    }
  }

  /** Redraws during a drag without recording undo steps (the drag records one at the end). */
  private live(s: Selection): void {
    this.view.setLevel(this.level, { terrain: s.kind === 'op', objects: s.kind !== 'op' && s.kind !== 'camera' });
  }

  private onUp(e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === 'create') return this.finishCreate(d);
    if (d.kind === 'pan') return;
    // One undo step for the whole drag, if it changed anything.
    if (JSON.stringify(this.level) !== d.beforeText) {
      this.checkpoint(d.beforeText);
      this.changed({ terrain: false, objects: false });
    }
  }

  private onDoubleClick(e: MouseEvent): void {
    if (this.tool === 'poly') return this.finishPoly();
    // Double-click on a selected polygon's edge inserts a vertex there.
    const s = this.selection;
    const op = s?.kind === 'op' ? this.level.terrain[s.index] : null;
    if (op?.op !== 'poly') return;
    const [x, y] = this.view.toLevel(e.clientX, e.clientY);
    let best = -1;
    let bestD = (HANDLE_PX * 1.5) / this.view.zoom;
    bestD *= bestD;
    op.points.forEach((p, i) => {
      const d2 = segmentDist2(x, y, p, op.points[(i + 1) % op.points.length]);
      if (d2 < bestD) (bestD = d2), (best = i);
    });
    if (best >= 0) {
      const index = (s as { index: number }).index;
      this.edit((l) => (l.terrain[index] as typeof op).points.splice(best + 1, 0, [this.snapV(x), this.snapV(y)]), { terrain: true });
    }
  }

  private finishCreate(d: DragState): void {
    const [x0, y0] = d.start;
    const [cx, cy] = this.cursor;
    const box: Box = { x: Math.min(x0, cx), y: Math.min(y0, cy), w: Math.abs(cx - x0), h: Math.abs(cy - y0) };
    const tool = this.tool;
    if (tool === 'rect' || tool === 'ellipse') {
      if (box.w < 2 || box.h < 2) return;
      const mat = this.material;
      const op: TerrainOp =
        tool === 'rect'
          ? { op: 'rect', mat, x: box.x, y: box.y, w: box.w, h: box.h }
          : { op: 'ellipse', mat, cx: Math.round(box.x + box.w / 2), cy: Math.round(box.y + box.h / 2), rx: Math.max(1, Math.round(box.w / 2)), ry: Math.max(1, Math.round(box.h / 2)) };
      if (this.erase) op.erase = true;
      this.edit((l) => l.terrain.push(op), { terrain: true });
      return this.afterCreate({ kind: 'op', index: this.level.terrain.length - 1 });
    }
    const type = tool as 'exit' | 'water' | 'fire' | 'trap';
    let area = box;
    if (box.w < 4 || box.h < 4) {
      // A click: default size, standing on the ground under the click.
      const [w, h] = AREA_DEFAULT[type];
      const gy = type === 'water' ? y0 : this.ground(x0, y0);
      area = { x: this.snapV(x0 - w / 2), y: type === 'water' ? y0 : gy - h, w, h };
    }
    this.edit((l) => l.objects.push({ type, ...area } as LevelObject), { objects: true });
    this.afterCreate({ kind: 'object', index: this.level.objects.length - 1 });
  }

  private finishPoly(): void {
    const pts = this.polyPoints;
    this.polyPoints = [];
    if (pts.length < 3) return;
    const op: TerrainOp = { op: 'poly', mat: this.material, points: pts };
    if (this.erase) op.erase = true;
    this.edit((l) => l.terrain.push(op), { terrain: true });
    this.afterCreate({ kind: 'op', index: this.level.terrain.length - 1 });
  }

  /** After placing something: select it and go back to the select tool. */
  private afterCreate(s: Selection): void {
    this.setTool('select');
    this.select(s);
  }

  private applyMove(s: Selection, dx: number, dy: number): void {
    const l = this.level;
    switch (s.kind) {
      case 'op':
        l.terrain[s.index] = moveOp(l.terrain[s.index], dx, dy);
        break;
      case 'object':
        l.objects[s.index] = moveObject(l.objects[s.index], dx, dy);
        break;
      case 'decor': {
        const d = l.decor![s.index];
        l.decor![s.index] = { ...d, x: d.x + dx, y: d.y + dy };
        break;
      }
      case 'camera': {
        const c = l.camera ?? { x: 0, y: 0 };
        l.camera = this.clampCamera(c.x + dx, c.y + dy);
        break;
      }
    }
  }

  private applyResize(s: Selection, box: Box): void {
    const l = this.level;
    if (s.kind === 'op') l.terrain[s.index] = fitOp(l.terrain[s.index], box);
    else if (s.kind === 'object') l.objects[s.index] = fitObject(l.objects[s.index], box);
    else if (s.kind === 'decor') {
      // Decorations keep their aspect: the height follows the box, the base stays centred under it.
      const d = l.decor![s.index];
      l.decor![s.index] = { ...d, h: Math.max(2, Math.round(box.h)), x: Math.round(box.x + box.w / 2), y: Math.round(box.y + box.h) };
    }
  }

  private clampCamera(x: number, y: number): { x: number; y: number } {
    return {
      x: Math.round(Math.max(0, Math.min(this.level.width - START_VIEW.w, x))),
      y: Math.round(Math.max(0, Math.min(this.level.height - START_VIEW.h, y))),
    };
  }

  private onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (target.closest('input, select, textarea')) {
      if (e.key === 'Escape') target.blur();
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') return e.preventDefault(), e.shiftKey ? this.redo() : this.undo();
    if (mod && key === 'y') return e.preventDefault(), this.redo();
    if (mod && key === 's') return e.preventDefault(), void this.save();
    if (mod && e.key === 'Enter') return e.preventDefault(), this.play();
    if (mod && key === 'd') return e.preventDefault(), this.duplicate();
    if (mod) return;
    if (e.key === ' ') return e.preventDefault(), void (this.spaceDown = true);
    if (e.key === 'Escape') {
      if (this.polyPoints.length) this.polyPoints = [];
      else if (this.tool !== 'select') this.setTool('select');
      else this.select(null);
      return;
    }
    if (e.key === 'Enter' && this.tool === 'poly') return this.finishPoly();
    if (e.key === 'Backspace' && this.tool === 'poly' && this.polyPoints.length) return void this.polyPoints.pop();
    if (e.key === 'Delete' || e.key === 'Backspace') return this.remove();
    if (e.key === '[' || e.key === ']') return this.reorder(e.key === ']' ? 1 : -1, e.shiftKey);
    if (e.key.startsWith('Arrow') && this.selection) {
      e.preventDefault();
      const step = e.shiftKey ? 16 : this.snap || 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      const s = this.selection;
      return this.edit(() => this.applyMove(s, dx, dy), { terrain: s.kind === 'op', objects: s.kind !== 'op' });
    }
    if (key === 'f') return this.view.fit();
    if (key === 'o') return (this.outlines = !this.outlines), this.refreshTop();
    const t = TOOLS.find((x) => x.key === key);
    if (t) this.setTool(t.tool);
  }

  private remove(): void {
    const s = this.selection;
    if (!s || s.kind === 'camera') return;
    this.edit((l) => {
      if (s.kind === 'op') l.terrain.splice(s.index, 1);
      else if (s.kind === 'object') l.objects.splice(s.index, 1);
      else l.decor!.splice(s.index, 1);
    }, { terrain: s.kind === 'op', objects: s.kind !== 'op' });
    this.select(null);
  }

  private duplicate(): void {
    const s = this.selection;
    if (!s || s.kind === 'camera') return;
    const off = Math.max(8, this.snap * 2);
    this.edit((l) => {
      if (s.kind === 'op') l.terrain.push(moveOp(clone(l.terrain[s.index]), off, off));
      else if (s.kind === 'object') l.objects.push(moveObject(clone(l.objects[s.index]), off, 0));
      else l.decor!.push({ ...clone(l.decor![s.index]), x: l.decor![s.index].x + off });
    }, { terrain: s.kind === 'op', objects: s.kind !== 'op' });
    const list = s.kind === 'op' ? this.level.terrain : s.kind === 'object' ? this.level.objects : this.level.decor!;
    this.select({ kind: s.kind, index: list.length - 1 });
  }

  /** Moves the selected shape later (drawn over others) or earlier; `toEnd`: all the way. */
  private reorder(dir: 1 | -1, toEnd = false): void {
    const s = this.selection;
    if (s?.kind !== 'op') return;
    const ops = this.level.terrain;
    const to = toEnd ? (dir > 0 ? ops.length - 1 : 0) : Math.max(0, Math.min(ops.length - 1, s.index + dir));
    if (to === s.index) return;
    this.edit((l) => {
      const [op] = l.terrain.splice(s.index, 1);
      l.terrain.splice(to, 0, op);
    }, { terrain: true });
    this.select({ kind: 'op', index: to });
  }

  private setTool(t: Tool): void {
    this.tool = t;
    this.polyPoints = [];
    this.tools.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  }

  // ---- frame --------------------------------------------------------------------

  private frame(dt: number): void {
    let draft: Parameters<EditorView['draw']>[0]['draft'];
    const d = this.drag;
    if (d?.kind === 'create') {
      const [x0, y0] = d.start;
      const [x1, y1] = this.cursor;
      const box = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      draft = { kind: this.tool === 'rect' ? 'rect' : this.tool === 'ellipse' ? 'ellipse' : 'area', box };
    } else if (this.tool === 'poly' && this.polyPoints.length) {
      draft = { kind: 'poly', points: this.polyPoints, cursor: this.cursor };
    }
    this.view.draw(
      { selection: this.selection, hover: this.hover, draft, outlines: this.outlines, grid: this.snap, decorBox: (i) => this.decorBox(i) },
      dt,
    );
  }

  private updateStatus(x: number, y: number): void {
    const hints: Record<Tool, string> = {
      select: 'Click to select · drag to move · handles resize · Alt-click a polygon point deletes it · double-click an edge adds one · Space/right-drag pans',
      rect: 'Drag to draw a rectangle',
      ellipse: 'Drag to draw an ellipse',
      poly: 'Click to add points · click the first point, double-click or Enter to finish · Backspace removes the last',
      entrance: 'Click where critters should drop from',
      exit: 'Click on the ground to place the exit',
      water: 'Drag the pool (or click for a default one)',
      fire: 'Drag the fire patch (or click to place one on the ground)',
      trap: 'Click on the ground to place a trap',
      decor: `Click to place "${this.decorName}" on the ground`,
    };
    this.status.textContent = `${Math.round(x)}, ${Math.round(y)}   ·   ${hints[this.tool]}`;
  }

  // ---- saving -------------------------------------------------------------------

  private async save(): Promise<void> {
    const errors = this.issues.filter((i) => i.severity === 'error');
    if (errors.length && !confirm(`This level has ${errors.length} error(s):\n\n${errors.map((e) => '• ' + e.message).join('\n')}\n\nSave anyway?`)) return;
    const text = formatLevel(this.level);
    const id = this.level.id;
    if (!ID_PATTERN.test(id)) return alert('Give the level a valid id first (lower-case letters, digits and dashes).');
    const existing = this.levels.find((l) => l.id === id);
    if (existing && formatLevel(existing) !== this.savedText && !confirm(`A level "${id}" already exists. Overwrite it?`)) return;
    this.verifyNow();
    const verified = this.verdict.status === 'won' && this.solution;
    if (!verified && !confirm(`${this.verdict.message}\n\nEvery level in the game needs a winning solution (CI replays them all). Save without one?`)) return;
    const files: Record<string, string> = { '.json': text };
    if (verified) files['.solution.json'] = formatSolution(this.solution!, id);
    if (import.meta.env.DEV) {
      const res = await fetch('/__editor/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, files }) });
      if (!res.ok) return alert(`Saving failed: ${await res.text()}`);
    } else {
      for (const [suffix, body] of Object.entries(files)) download(`${id}${suffix}`, body);
    }
    if (verified) this.solutions[id] = { ...this.solution!, level: id };
    const what = verified ? `levels/${id}.json and its solution` : `levels/${id}.json (no solution)`;
    const saved = import.meta.env.DEV ? `Saved ${what}` : `Downloaded ${id}.json${verified ? ' and its solution' : ''}: put them in levels/`;
    this.savedText = text;
    const i = this.levels.findIndex((l) => l.id === id);
    if (i >= 0) this.levels[i] = clone(this.level);
    else this.levels.push(clone(this.level));
    this.buildTop();
    this.changed({ terrain: false, objects: false });
    this.flash(saved);
  }

  private flash(msg: string): void {
    const el = this.top.querySelector('.ed-flash') as HTMLElement;
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 2500);
  }

  // ---- UI -----------------------------------------------------------------------

  private buildTop(): void {
    const opts = this.levels.map((l) => `<option value="${l.id}">${esc(l.name)} (${l.id})</option>`).join('');
    this.top.innerHTML = `
      <a class="ed-brand" href="./" title="Back to the game">Critter Explorer · Editor</a>
      <select class="ed-open" title="Open a level"><option value="">Open…</option><option value="__new">New level</option>${opts}</select>
      <span class="ed-title"></span>
      <span class="ed-sep"></span>
      <button data-act="undo" title="Undo (Ctrl+Z)">↶</button>
      <button data-act="redo" title="Redo (Ctrl+Shift+Z)">↷</button>
      <label title="Snap to grid (hold Alt while dragging to place freely)">Snap <select class="ed-snap">${[0, 1, 2, 4, 8, 16].map((s) => `<option value="${s}"${s === this.snap ? ' selected' : ''}>${s || 'off'}</option>`).join('')}</select></label>
      <label title="Shape outlines (O)"><input type="checkbox" class="ed-outlines"> Outlines</label>
      <button data-act="fit" title="Fit the level (F)">Fit</button>
      <span class="ed-flash"></span>
      <span class="ed-grow"></span>
      <span class="ed-issues-count"></span>
      <span class="ed-verdict"></span>
      <button data-act="play" title="Play-test in a new tab; win to record the solution (Ctrl+Enter)">▶ Play</button>
      <button data-act="download" title="Download the level as JSON">Download</button>
      <button data-act="save" class="primary" title="Save (Ctrl+S)">${import.meta.env.DEV ? 'Save to levels/' : 'Save'}</button>`;
    const open = this.top.querySelector('.ed-open') as HTMLSelectElement;
    open.addEventListener('change', () => {
      const v = open.value;
      open.value = '';
      if (v === '__new') this.open(null);
      else if (v) this.open(this.levels.find((l) => l.id === v) ?? null);
    });
    this.top.querySelector('.ed-snap')!.addEventListener('change', (e) => (this.snap = Number((e.target as HTMLSelectElement).value)));
    this.top.querySelector('.ed-outlines')!.addEventListener('change', (e) => (this.outlines = (e.target as HTMLInputElement).checked));
    this.top.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'undo') this.undo();
        else if (act === 'redo') this.redo();
        else if (act === 'fit') this.view.fit();
        else if (act === 'save') void this.save();
        else if (act === 'play') this.play();
        else if (act === 'download') download(`${this.level.id}.json`, formatLevel(this.level));
        b.blur();
      }),
    );
    this.refreshTop();
  }

  private refreshTop(): void {
    const title = this.top.querySelector('.ed-title');
    if (!title) return;
    title.textContent = `${this.level.name} (${this.level.id})${this.dirty() ? ' •' : ''}`;
    title.setAttribute('title', this.dirty() ? 'Unsaved changes (kept in this browser until you save)' : 'Saved');
    (this.top.querySelector('.ed-outlines') as HTMLInputElement).checked = this.outlines;
    const errors = this.issues.filter((i) => i.severity === 'error').length;
    const warnings = this.issues.length - errors;
    const count = this.top.querySelector('.ed-issues-count') as HTMLElement;
    count.textContent = errors ? `${errors} error${errors > 1 ? 's' : ''}` : warnings ? `${warnings} warning${warnings > 1 ? 's' : ''}` : '✓ No problems';
    count.className = `ed-issues-count ${errors ? 'bad' : warnings ? 'warn' : 'ok'}`;
    const v = this.top.querySelector('.ed-verdict') as HTMLElement;
    const short = { none: 'Not verified', won: '✓ Verified', lost: '✗ Solution fails', error: '✗ Can’t verify' } as const;
    v.textContent = short[this.verdict.status];
    v.title = this.verdict.message;
    v.className = `ed-verdict ${this.verdict.status}`;
  }

  private buildTools(): void {
    const btn = (t: (typeof TOOLS)[number]) =>
      `<button data-tool="${t.tool}" class="${t.tool === this.tool ? 'on' : ''}" title="${t.label}${t.key ? ` (${t.key.toUpperCase()})` : ''}">${t.label}${t.key ? `<kbd>${t.key.toUpperCase()}</kbd>` : ''}</button>`;
    this.tools.innerHTML = `
      <h3>Terrain</h3>${TOOLS.filter((t) => t.group === 'shape').map(btn).join('')}
      <h3>Material</h3>
      <div class="ed-mats">${MATERIALS.map((m) => `<button data-mat="${m}" class="mat mat-${m}${m === this.material ? ' on' : ''}" title="${m}">${m.replace('oneway-', 'one-way ')}</button>`).join('')}</div>
      <label class="ed-erase" title="New shapes cut holes instead of adding material"><input type="checkbox"> Erase (cut holes)</label>
      <h3>Objects</h3>${TOOLS.filter((t) => t.group === 'object').map(btn).join('')}
      <select class="ed-decor" title="Decoration to place">${this.decorNames.map((n) => `<option${n === this.decorName ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
    this.tools.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => (this.setTool(b.dataset.tool as Tool), b.blur())));
    this.tools.querySelectorAll<HTMLButtonElement>('[data-mat]').forEach((b) =>
      b.addEventListener('click', () => {
        this.material = b.dataset.mat!;
        this.tools.querySelectorAll('[data-mat]').forEach((x) => x.classList.toggle('on', x === b));
        // With a shape selected, the swatch also changes that shape.
        const s = this.selection;
        if (s?.kind === 'op') this.edit((l) => (l.terrain[s.index] = { ...l.terrain[s.index], mat: this.material }), { terrain: true });
        b.blur();
      }),
    );
    const erase = this.tools.querySelector('.ed-erase input') as HTMLInputElement;
    erase.addEventListener('change', () => {
      this.erase = erase.checked;
      const s = this.selection;
      if (s?.kind === 'op') this.edit((l) => setErase(l.terrain[s.index], this.erase), { terrain: true });
    });
    const decor = this.tools.querySelector('.ed-decor') as HTMLSelectElement;
    decor.addEventListener('change', () => {
      this.decorName = decor.value;
      this.setTool('decor');
    });
  }

  /** The right panel: the selection's properties, or the level's settings; problems below. */
  private buildPanel(): void {
    const s = this.selection;
    const p = this.panel;
    p.innerHTML = '';
    const form = document.createElement('div');
    form.className = 'ed-form';
    p.appendChild(form);
    const l = this.level;

    const heading = (text: string) => form.insertAdjacentHTML('beforeend', `<h3>${esc(text)}</h3>`);
    /** A field bound to a value: commits as one undo step on change. */
    const field = (label: string, value: string | number | boolean | undefined, apply: (v: string, checked: boolean) => void, opts: { type?: string; options?: string[]; hint?: string; what?: { terrain?: boolean; objects?: boolean } } = {}) => {
      const row = document.createElement('label');
      row.className = 'ed-row';
      row.innerHTML = `<span>${esc(label)}</span>`;
      let input: HTMLInputElement | HTMLSelectElement;
      if (opts.options) {
        input = document.createElement('select');
        for (const o of opts.options) input.add(new Option(o, o, false, o === value));
      } else {
        input = document.createElement('input');
        input.type = opts.type ?? (typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'checkbox' : 'text');
        if (input.type === 'checkbox') input.checked = !!value;
        else input.value = value === undefined ? '' : String(value);
        if (opts.hint) input.placeholder = opts.hint;
      }
      input.addEventListener('change', () => {
        this.edit(() => apply(input.value, (input as HTMLInputElement).checked), opts.what ?? { terrain: true, objects: true });
      });
      row.appendChild(input);
      form.appendChild(row);
    };
    const num = (v: string) => (v.trim() === '' ? undefined : Math.round(Number(v)));
    const buttons = (list: [string, string, () => void][]) => {
      const row = document.createElement('div');
      row.className = 'ed-buttons';
      for (const [label, title, fn] of list) {
        const b = document.createElement('button');
        b.textContent = label;
        b.title = title;
        b.addEventListener('click', fn);
        row.appendChild(b);
      }
      form.appendChild(row);
    };

    if (s?.kind === 'op') {
      const op = l.terrain[s.index];
      heading(`${op.erase ? 'Hole' : 'Shape'} ${s.index + 1} of ${l.terrain.length}: ${op.op}`);
      const set = (k: string) => (v: string) => ((l.terrain[s.index] as unknown as Record<string, number>)[k] = num(v) ?? 0);
      if (op.op === 'rect') for (const k of ['x', 'y', 'w', 'h'] as const) field(k, op[k], set(k), { what: { terrain: true } });
      if (op.op === 'ellipse') for (const k of ['cx', 'cy', 'rx', 'ry'] as const) field(k, op[k], set(k), { what: { terrain: true } });
      if (op.op === 'poly') {
        field('points', JSON.stringify(op.points), (v) => {
          const pts = JSON.parse(v) as [number, number][];
          if (Array.isArray(pts) && pts.length >= 3) (l.terrain[s.index] as typeof op).points = pts;
        }, { what: { terrain: true } });
      }
      field('material', op.mat, (v) => (l.terrain[s.index].mat = v), { options: MATERIALS, what: { terrain: true } });
      field('erase (cut a hole)', !!op.erase, (_, c) => setErase(l.terrain[s.index], c), { what: { terrain: true } });
      buttons([
        ['To back', 'Draw first: later shapes cover it (Shift+[)', () => this.reorder(-1, true)],
        ['Back', 'One step back ([)', () => this.reorder(-1)],
        ['Forward', 'One step forward (])', () => this.reorder(1)],
        ['To front', 'Draw last, over everything (Shift+])', () => this.reorder(1, true)],
      ]);
      buttons([
        ['Duplicate', 'Ctrl+D', () => this.duplicate()],
        ['Delete', 'Delete', () => this.remove()],
      ]);
    } else if (s?.kind === 'object') {
      const o = l.objects[s.index];
      heading(o.type[0].toUpperCase() + o.type.slice(1));
      const set = (k: string) => (v: string) => ((l.objects[s.index] as unknown as Record<string, number>)[k] = num(v) ?? 0);
      const what = { objects: true };
      field('x', o.x, set('x'), { what });
      field('y', o.y, set('y'), { what });
      if (o.type === 'entrance') {
        field('critters walk', o.dir === -1 ? 'left' : 'right', (v) => {
          const e = l.objects[s.index] as Extract<LevelObject, { type: 'entrance' }>;
          if (v === 'left') e.dir = -1;
          else delete e.dir;
        }, { options: ['right', 'left'], what });
      } else {
        field('w', o.w, set('w'), { what });
        field('h', o.h, set('h'), { what });
      }
      if (o.type === 'trap') {
        field('cooldown (s)', o.cooldown, (v) => {
          const t = l.objects[s.index] as Extract<LevelObject, { type: 'trap' }>;
          const n = v.trim() === '' ? undefined : Number(v);
          if (n === undefined) delete t.cooldown;
          else t.cooldown = n;
        }, { type: 'number', hint: 'default', what });
      }
      buttons([
        ['Duplicate', 'Ctrl+D', () => this.duplicate()],
        ['Delete', 'Delete', () => this.remove()],
      ]);
    } else if (s?.kind === 'decor') {
      const d = l.decor![s.index];
      heading('Decoration');
      const what = { objects: true };
      const upd = (patch: Partial<Decor>) => {
        const next = { ...l.decor![s.index], ...patch };
        for (const k of Object.keys(next) as (keyof Decor)[]) if (next[k] === undefined || next[k] === false) delete next[k];
        l.decor![s.index] = next;
      };
      field('name', d.name, (v) => upd({ name: v }), { options: this.decorNames, what });
      field('x', d.x, (v) => upd({ x: num(v) ?? 0 }), { what });
      field('y (base)', d.y, (v) => upd({ y: num(v) ?? 0 }), { what });
      field('height', d.h, (v) => upd({ h: num(v) }), { type: 'number', hint: 'natural', what });
      field('flip', !!d.flip, (_, c) => upd({ flip: c }), { what });
      field('in front of critters', !!d.front, (_, c) => upd({ front: c }), { what });
      buttons([
        ['Duplicate', 'Ctrl+D', () => this.duplicate()],
        ['Delete', 'Delete', () => this.remove()],
      ]);
    } else if (s?.kind === 'camera') {
      heading('Start view');
      form.insertAdjacentHTML('beforeend', '<p class="ed-note">What a player sees first on a 1080p screen. Drag its edge to move it.</p>');
      const c = l.camera ?? { x: 0, y: 0 };
      field('x', c.x, (v) => (l.camera = this.clampCamera(num(v) ?? 0, c.y)), { what: {} });
      field('y', c.y, (v) => (l.camera = this.clampCamera(c.x, num(v) ?? 0)), { what: {} });
    } else {
      heading('Level');
      field('id (file name)', l.id, (v) => (l.id = v.trim()), { what: {} });
      field('name', l.name, (v) => (l.name = v), { what: {} });
      field('tier', l.tier, (v) => (l.tier = v.trim()), { what: {} });
      field('width', l.width, (v) => (l.width = Math.max(64, num(v) ?? l.width)));
      field('height', l.height, (v) => (l.height = Math.max(64, num(v) ?? l.height)));
      field('critters released', l.total, (v) => (l.total = num(v) ?? l.total), { what: {} });
      field('critters to save', l.required, (v) => (l.required = num(v) ?? l.required), { what: {} });
      field('release rate (1–99)', l.releaseRate, (v) => (l.releaseRate = num(v) ?? l.releaseRate), { what: {} });
      field('time limit (s)', l.timeLimit, (v) => (l.timeLimit = num(v) ?? l.timeLimit), { what: {} });
      field('random seed', l.seed ?? 1, (v) => (l.seed = num(v) ?? 1), { what: {} });
      heading('Skills');
      for (const sk of SKILLS) {
        field(sk, l.skills[sk] ?? 0, (v) => {
          const n = num(v) ?? 0;
          if (n > 0) l.skills[sk] = Math.min(99, n);
          else delete l.skills[sk];
        }, { what: {} });
      }
      form.insertAdjacentHTML('beforeend', '<p class="ed-note">Select something on the canvas to edit it. The dashed frame is the start view.</p>');
    }

    const issues = document.createElement('div');
    issues.className = 'ed-issues';
    issues.innerHTML = `<h3>Solution</h3><p class="ed-verdict-line ${this.verdict.status}">${esc(this.verdict.message)}</p><h3>Problems</h3>${this.issues.length ? '' : '<p class="ed-note">None found.</p>'}`;
    for (const i of this.issues) {
      const b = document.createElement('button');
      b.className = `ed-issue ${i.severity}`;
      b.textContent = i.message;
      if (i.item) b.addEventListener('click', () => this.select(i.item!));
      else b.disabled = true;
      issues.appendChild(b);
    }
    p.appendChild(issues);
    // Keep a highlighted canvas selection in step with the panel.
    if (this.hover && same(this.hover, s)) this.hover = null;
  }
}

function setErase(op: TerrainOp, on: boolean): void {
  if (on) op.erase = true;
  else delete op.erase;
}

function inBox(b: Box, x: number, y: number, tol: number): boolean {
  return x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol;
}

function cursorFor(h: Handle): string {
  return h === 'n' || h === 's' ? 'ns-resize' : h === 'e' || h === 'w' ? 'ew-resize' : h === 'nw' || h === 'se' ? 'nwse-resize' : 'nesw-resize';
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function download(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
