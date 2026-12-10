import { Container, Sprite } from 'pixi.js';
import type { Atlas } from './atlas';
import type { CameraState } from './backdrop';

interface FramingPiece {
  sprite: Sprite;
  frame: string;
  anchorX: number;
  anchorY: number;
  /** Screen anchor fraction (0 = left/top, 1 = right/bottom). */
  screenX: number;
  screenY: number;
  /** Height as a fraction of viewport height. */
  heightFrac: number;
  /** Parallax drift in screen px per camera pan (subtle foreground motion). */
  driftX: number;
  driftY: number;
  /** Repeat period as a multiple of screen width (0 = corner-pinned with subtle drift). */
  wrapSpan: number;
  alpha: number;
  swayDeg: number;
  swaySpeed: number;
  phase: number;
}

/**
 * Soft out-of-focus foreground silhouette layer (canopy branches at top corners
 * and dark ferns along the bottom edge) providing 3-layer camera depth without
 * obstructing the central play area or HUD.
 */
export class Foreground {
  readonly container = new Container();
  private readonly pieces: FramingPiece[] = [];
  private time = 0;

  constructor(private readonly atlas: Atlas) {
    const defs: Omit<FramingPiece, 'sprite'>[] = [
      // Top corner canopy branches: anchored firmly to the screen corners with gentle breeze sway.
      {
        frame: 'fg-top-left',
        anchorX: 0,
        anchorY: 0,
        screenX: -0.02,
        screenY: -0.01,
        heightFrac: 0.25,
        driftX: 0.04,
        driftY: 0.03,
        wrapSpan: 0,
        alpha: 0.72,
        swayDeg: 1.0,
        swaySpeed: 1.05,
        phase: 0.2,
      },
      {
        frame: 'fg-top-right',
        anchorX: 1,
        anchorY: 0,
        screenX: 1.02,
        screenY: -0.01,
        heightFrac: 0.26,
        driftX: 0.04,
        driftY: 0.03,
        wrapSpan: 0,
        alpha: 0.72,
        swayDeg: 1.1,
        swaySpeed: 0.95,
        phase: 2.1,
      },
      // Drifting overhead vine cluster that glides slowly in foreground parallax as you pan.
      {
        frame: 'fg-top-mid',
        anchorX: 0.5,
        anchorY: 0,
        screenX: 0.28,
        screenY: -0.03,
        heightFrac: 0.14,
        driftX: 1.18,
        driftY: 0.05,
        wrapSpan: 1.65,
        alpha: 0.44,
        swayDeg: 1.3,
        swaySpeed: 1.2,
        phase: 1.4,
      },
      // Bottom corner dark ferns framing the viewport outside the bottom HUD bar.
      {
        frame: 'fg-bot-left',
        anchorX: 0,
        anchorY: 1,
        screenX: -0.015,
        screenY: 1.02,
        heightFrac: 0.22,
        driftX: 0.05,
        driftY: 0.04,
        wrapSpan: 0,
        alpha: 0.76,
        swayDeg: 1.3,
        swaySpeed: 1.3,
        phase: 0.8,
      },
      {
        frame: 'fg-bot-right',
        anchorX: 1,
        anchorY: 1,
        screenX: 1.015,
        screenY: 1.02,
        heightFrac: 0.21,
        driftX: 0.05,
        driftY: 0.04,
        wrapSpan: 0,
        alpha: 0.76,
        swayDeg: 1.2,
        swaySpeed: 1.15,
        phase: 3.1,
      },
      // Subtle low foreground fern tuft gliding across the very bottom edge on camera pan.
      {
        frame: 'fg-bot-mid',
        anchorX: 0.5,
        anchorY: 1,
        screenX: 0.82,
        screenY: 1.04,
        heightFrac: 0.12,
        driftX: 1.22,
        driftY: 0.06,
        wrapSpan: 1.8,
        alpha: 0.45,
        swayDeg: 1.0,
        swaySpeed: 1.4,
        phase: 4.2,
      },
    ];
    for (const def of defs) {
      if (!atlas.has(def.frame)) continue;
      const sp = new Sprite(atlas.texture(def.frame));
      sp.anchor.set(def.anchorX, def.anchorY);
      sp.alpha = def.alpha;
      this.container.addChild(sp);
      this.pieces.push({ ...def, sprite: sp });
    }
  }

  update(cam: CameraState, dt = 0): void {
    this.time += dt;
    const t = this.time;
    for (const p of this.pieces) {
      const a = this.atlas.art(p.frame);
      const h = cam.screenH * p.heightFrac;
      const w = (h * a.w) / a.h;
      p.sprite.width = w;
      p.sprite.height = h;
      let x: number;
      if (p.wrapSpan > 0) {
        const span = cam.screenW * p.wrapSpan;
        const raw = p.screenX * span - cam.x * cam.zoom * p.driftX;
        x = (((raw % span) + span) % span) - span * 0.2;
      } else {
        // Corner-pinned pieces shift gently within a tight margin so they always hug the screen corner.
        const maxShift = cam.screenW * 0.025;
        const shift = Math.max(-maxShift, Math.min(maxShift, -(cam.x * cam.zoom * p.driftX) % (maxShift * 2)));
        x = p.screenX * cam.screenW + shift * 0.4;
      }
      const yShift = Math.min(cam.screenH * 0.025, Math.max(0, (cam.maxY - cam.y) * cam.zoom * p.driftY));
      const y = p.screenY * cam.screenH + (p.anchorY > 0.5 ? yShift : -yShift);
      p.sprite.position.set(x, y);
      p.sprite.angle = p.swayDeg * Math.sin(t * p.swaySpeed + p.phase);
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
