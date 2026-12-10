import { MAT } from '../sim/materials';
import type { Terrain } from '../sim/terrain';
import type { GameView } from './game-view';

const STORAGE_KEY = 'critter-explorer:minimap';
const MAX_W = 220;
const MAX_H = 82;

/**
 * Interactive wood-framed level minimap: caches the terrain silhouette in an
 * offscreen canvas (re-rasterised only when terrain changes), overlays hazards,
 * portals, live critters, and the camera viewport box, and lets players click
 * or drag to pan wide levels instantaneously.
 */
export class Minimap {
  readonly element: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly terrainCanvas = document.createElement('canvas');
  private readonly terrainCtx: CanvasRenderingContext2D;
  private visible: boolean;
  private cssW = MAX_W;
  private cssH = 72;
  private lastLevelId = '';
  private lastTerrainVersion = -1;
  private dragging = false;

  constructor(private readonly view: GameView) {
    this.visible = readVisible();
    this.element = document.createElement('div');
    this.element.className = 'minimap';
    this.element.title = 'Click or drag to pan (Tab to toggle)';

    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.terrainCtx = this.terrainCanvas.getContext('2d')!;
    this.element.appendChild(this.canvas);
    this.syncVisibility();
    this.bindPointer();
  }

  get isVisible(): boolean {
    return this.visible;
  }

  toggle(): boolean {
    this.visible = !this.visible;
    try {
      window.localStorage?.setItem(STORAGE_KEY, this.visible ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    this.syncVisibility();
    return this.visible;
  }

  setSuppressed(suppressed: boolean): void {
    this.element.classList.toggle('suppressed', suppressed);
  }

  render(): void {
    if (!this.visible || this.element.classList.contains('suppressed')) return;
    const w = this.view.world;
    if (!w) return;

    const t = w.terrain;
    if (w.level.id !== this.lastLevelId) {
      this.lastLevelId = w.level.id;
      this.lastTerrainVersion = -1;
      this.resizeFor(t.width, t.height);
    }
    if (this.view.terrainVersion !== this.lastTerrainVersion) {
      this.lastTerrainVersion = this.view.terrainVersion;
      this.rasterTerrain(t);
    }

    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const sx = cw / t.width;
    const sy = ch / t.height;

    // 1. Cached terrain silhouette.
    ctx.drawImage(this.terrainCanvas, 0, 0, cw, ch);

    // 2. Objects: water, fire, traps, entrance, exit.
    const now = performance.now() * 0.004;
    for (const o of w.level.objects) {
      switch (o.type) {
        case 'water':
          ctx.fillStyle = 'rgba(46, 172, 200, 0.85)';
          ctx.fillRect(o.x * sx, o.y * sy, Math.max(2, o.w * sx), Math.max(2, o.h * sy));
          break;
        case 'fire':
          ctx.fillStyle = 'rgba(255, 118, 36, 0.92)';
          ctx.fillRect(o.x * sx, o.y * sy, Math.max(2, o.w * sx), Math.max(2, o.h * sy));
          break;
        case 'trap':
          ctx.fillStyle = '#e85050';
          ctx.fillRect(o.x * sx - 1, o.y * sy - 1, Math.max(3, o.w * sx + 2), Math.max(3, o.h * sy + 2));
          break;
        case 'entrance':
          ctx.fillStyle = '#f0c66c';
          ctx.fillRect(o.x * sx - 2.5, o.y * sy - 4, 5, 4);
          break;
        case 'exit': {
          const cx = (o.x + o.w / 2) * sx;
          const cy = (o.y + o.h / 2) * sy;
          const r = 3.2 + Math.sin(now * 1.4) * 0.8;
          ctx.fillStyle = 'rgba(95, 240, 255, 0.32)';
          ctx.beginPath();
          ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#7ef6ff';
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
      }
    }

    // 3. Live critters.
    const hovered = this.view.hovered;
    for (const c of w.critters) {
      if (!c.alive) continue;
      const cx = c.x * sx;
      const cy = (c.y - 10) * sy;
      if (c === hovered) {
        ctx.fillStyle = '#8efaff';
        ctx.fillRect(cx - 2, cy - 2, 4, 4);
      } else if (c.state === 'block') {
        ctx.fillStyle = '#ff5656';
        ctx.fillRect(cx - 1.8, cy - 1.8, 3.6, 3.6);
      } else {
        ctx.fillStyle = '#ffa06e';
        ctx.fillRect(cx - 1.3, cy - 1.3, 2.6, 2.6);
      }
    }

    // 4. Camera viewport box.
    const cam = this.view.getCameraRect();
    const rx = Math.max(0.5, cam.x * sx);
    const ry = Math.max(0.5, cam.y * sy);
    const rw = Math.min(cw - rx - 0.5, cam.w * sx);
    const rh = Math.min(ch - ry - 0.5, cam.h * sy);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.lineWidth = 2.6;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.strokeStyle = '#f3e6c8';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(rx, ry, rw, rh);
  }

  private resizeFor(levelW: number, levelH: number): void {
    const aspect = levelW / Math.max(1, levelH);
    let w = MAX_W;
    let h = Math.round(w / aspect);
    if (h > MAX_H) {
      h = MAX_H;
      w = Math.round(h * aspect);
    }
    this.cssW = Math.max(120, w);
    this.cssH = Math.max(48, h);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.cssW * dpr);
    this.canvas.height = Math.round(this.cssH * dpr);
    this.canvas.style.width = `${this.cssW}px`;
    this.canvas.style.height = `${this.cssH}px`;
    this.terrainCanvas.width = this.cssW;
    this.terrainCanvas.height = this.cssH;
  }

  private rasterTerrain(t: Terrain): void {
    const w = this.terrainCanvas.width;
    const h = this.terrainCanvas.height;
    const img = this.terrainCtx.createImageData(w, h);
    const data = img.data;
    const mat = t.mat;
    const tw = t.width;
    const th = t.height;

    for (let y = 0; y < h; y++) {
      const sy = Math.min(th - 1, Math.floor(((y + 0.5) * th) / h));
      const row = sy * tw;
      const aboveRow = Math.max(0, sy - 4) * tw;
      // Soft forest twilight sky gradient for air pixels.
      const gFrac = y / Math.max(1, h - 1);
      const skyR = Math.round(18 + 14 * gFrac);
      const skyG = Math.round(36 + 18 * gFrac);
      const skyB = Math.round(28 + 12 * gFrac);

      for (let x = 0; x < w; x++) {
        const sx = Math.min(tw - 1, Math.floor(((x + 0.5) * tw) / w));
        const m = mat[row + sx];
        const o = (y * w + x) * 4;
        if (m === MAT.AIR) {
          data[o] = skyR;
          data[o + 1] = skyG;
          data[o + 2] = skyB;
          data[o + 3] = 235;
          continue;
        }
        const topEdge = mat[aboveRow + sx] === MAT.AIR;
        if (m === MAT.SOIL) {
          if (topEdge) (data[o] = 104), (data[o + 1] = 148), (data[o + 2] = 62);
          else (data[o] = 122), (data[o + 1] = 82), (data[o + 2] = 48);
        } else if (m === MAT.ROCK) {
          if (topEdge) (data[o] = 108), (data[o + 1] = 144), (data[o + 2] = 74);
          else (data[o] = 106), (data[o + 1] = 120), (data[o + 2] = 104);
        } else if (m === MAT.STEEL) {
          data[o] = 86;
          data[o + 1] = 128;
          data[o + 2] = 124;
        } else if (m === MAT.PLANK) {
          data[o] = 224;
          data[o + 1] = 176;
          data[o + 2] = 92;
        } else {
          // One-way rune stone: luminous emerald-teal accent.
          data[o] = 74;
          data[o + 1] = 224;
          data[o + 2] = 178;
        }
        data[o + 3] = 255;
      }
    }
    this.terrainCtx.putImageData(img, 0, 0);
  }

  private panToEvent(e: PointerEvent): void {
    const w = this.view.world;
    if (!w) return;
    const rect = this.canvas.getBoundingClientRect();
    const fx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const fy = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    this.view.centerCameraOn(fx * w.level.width, fy * w.level.height);
  }

  private bindPointer(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.canvas.setPointerCapture(e.pointerId);
      this.dragging = true;
      this.panToEvent(e);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      e.stopPropagation();
      this.panToEvent(e);
    });
    const end = (e: PointerEvent) => {
      if (!this.dragging) return;
      e.stopPropagation();
      this.dragging = false;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  private syncVisibility(): void {
    this.element.classList.toggle('hidden', !this.visible);
  }
}

function readVisible(): boolean {
  try {
    const v = window.localStorage?.getItem(STORAGE_KEY);
    if (v === '0') return false;
    if (v === '1') return true;
  } catch {
    // ignore
  }
  return true;
}
