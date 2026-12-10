import { Application, Container, Graphics, Text } from 'pixi.js';
import type { CritterState } from '../sim/critter';
import { poseCritter } from '../render/critter-anims';
import { CritterRig, loadCritterAtlas, RIG_HEIGHT, setCritterDetail, type BoneName } from '../render/critter-rig';
import { BODY_H, DEATH_TICKS, TICK_MS } from '../sim/constants';
import { MAT } from '../sim/materials';
import { Terrain } from '../sim/terrain';
import { Atlas } from '../render/atlas';
import { Fx } from '../render/fx';

const STATES: { state: CritterState; label: string; loop: number; fuse?: boolean; climber?: boolean; floater?: boolean }[] = [
  { state: 'walk', label: 'walk', loop: 80 },
  { state: 'walk', label: 'walk + bomb', loop: 80, fuse: true },
  { state: 'fall', label: 'fall', loop: 60 },
  { state: 'float', label: 'float', loop: 160, floater: true },
  { state: 'climb', label: 'climb', loop: 96, climber: true },
  { state: 'hoist', label: 'hoist', loop: 24, climber: true },
  { state: 'block', label: 'block', loop: 120 },
  { state: 'build', label: 'build', loop: 64 },
  { state: 'shrug', label: 'shrug', loop: 40 },
  { state: 'bash', label: 'bash', loop: 60 },
  { state: 'mine', label: 'mine', loop: 64 },
  { state: 'dig', label: 'dig', loop: 48 },
  { state: 'ohno', label: 'oh no', loop: 40 },
  { state: 'splat', label: 'splat', loop: 50 },
  { state: 'drown', label: 'drown', loop: 50 },
  { state: 'burn', label: 'burn', loop: 50 },
  { state: 'exiting', label: 'exit', loop: 40 },
  { state: 'walk', label: 'climber + floater', loop: 80, climber: true, floater: true },
];

/**
 * Dev page (?rig): every critter animation in a grid, looping.
 * ?rig&t=<ticks> freezes all of them at one time (for screenshots).
 */
export async function rigPreview(parent: HTMLElement): Promise<void> {
  const app = new Application();
  await app.init({ resizeTo: parent, background: '#2a3a33', antialias: true, autoDensity: true, resolution: Math.min(devicePixelRatio || 1, 3), preference: 'webgl' });
  parent.appendChild(app.canvas);
  await loadCritterAtlas();
  const params = new URL(location.href).searchParams;
  if (params.has('rest')) return restPose(app);
  if (params.has('deaths')) return deaths(app, params);
  const frozen = params.has('t') ? Number(params.get('t')) : null;
  const facing = params.get('dir') === 'left' ? -1 : 1;
  const cols = 6;
  const cellW = app.screen.width / cols;
  const cellH = app.screen.height / Math.ceil(STATES.length / cols);
  // Critter height on screen; `&px=60` shows the in-game size.
  const size = params.has('px') ? Number(params.get('px')) : Math.min(cellW, cellH) * 0.62;
  const items = STATES.map((def, i) => {
    const cell = new Container();
    cell.position.set((i % cols) * cellW + cellW / 2, Math.floor(i / cols) * cellH + cellH * 0.8);
    const ground = new Graphics().rect(-cellW * 0.4, 0, cellW * 0.8, 3).fill(0x55705f);
    const label = new Text({ text: def.label, style: { fill: 0xe8eef0, fontSize: 16, fontFamily: 'system-ui' } });
    label.anchor.set(0.5, 0);
    label.y = 10;
    const rig = new CritterRig();
    cell.addChild(ground, rig.root, label);
    app.stage.addChild(cell);
    return { def, rig, seed: i };
  });
  setCritterDetail((size * app.renderer.resolution) / RIG_HEIGHT);
  // `&hide=armUpperNear,legUpperFar`: hide bones (and their children) to inspect the rest.
  const hidden = (params.get('hide') ?? '').split(',').filter(Boolean) as BoneName[];
  for (const it of items) for (const n of hidden) it.rig.bone(n).node.alpha = 0;
  // `&tint`: colour the limbs (near arm red, far arm blue, legs green) to check the assembly.
  if (params.has('tint')) {
    const colours: [BoneName[], number][] = [
      [['armUpperNear', 'armLowerNear'], 0xff6060],
      [['armUpperFar', 'armLowerFar'], 0x6080ff],
      [['legUpperNear', 'legLowerNear', 'legUpperFar', 'legLowerFar'], 0x60ff60],
    ];
    for (const it of items) for (const [names, c] of colours) for (const n of names) { const sp = it.rig.bone(n).sprite; if (sp) sp.tint = c; }
  }
  let t = 0;
  app.ticker.add((tk) => {
    t += tk.deltaMS / TICK_MS;
    for (const it of items) {
      const tt = frozen ?? t % it.def.loop;
      poseCritter(
        it.rig,
        { state: it.def.state, t: tt, seed: it.seed, fuse: it.def.fuse ? 100 : 0, climber: Boolean(it.def.climber), floater: Boolean(it.def.floater) },
        facing,
        size / BODY_H,
      );
    }
  });
}

/** ?rig&rest: one critter at rest, large, with joints marked and bounds logged. */
function restPose(app: Application): void {
  const rig = new CritterRig();
  const h = app.screen.height * 0.8;
  const root = new Container();
  root.position.set(app.screen.width / 2, app.screen.height * 0.9);
  app.stage.addChild(root);
  root.addChild(new Graphics().rect(-400, 0, 800, 2).fill(0x88aa99));
  root.addChild(rig.root);
  rig.root.scale.set(h / RIG_HEIGHT);
  const marks = new Graphics();
  root.addChild(marks);
  // `&clean`: no ground line or joint marks (a reference picture of the character).
  if (new URL(location.href).searchParams.has('clean')) {
    root.removeChildAt(0);
    return;
  }
  app.ticker.addOnce(() => {
    for (const b of rig.bones.values()) {
      const p = root.toLocal(b.node.getGlobalPosition());
      marks.circle(p.x, p.y, 5).fill(0xff3355);
      const t = new Text({ text: b.name, style: { fill: 0xffffff, fontSize: 12 } });
      t.position.set(p.x + 6, p.y - 6);
      root.addChild(t);
      if (b.sprite) {
        const r = b.sprite.getBounds();
        console.log(`${b.name}: visible=${b.sprite.visible} bounds ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    const rb = rig.root.getLocalBounds();
    console.log(`rig local bounds: x ${Math.round(rb.x)}..${Math.round(rb.x + rb.width)} y ${Math.round(rb.y)}..${Math.round(rb.y + rb.height)}`);
  });
}

/**
 * ?rig&deaths: splat, burn and drown with their effects, replaying every 3 s.
 * `&ft=<seconds>` freezes them that long after the death (for screenshots).
 */
async function deaths(app: Application, params: URLSearchParams): Promise<void> {
  const atlas = await Atlas.load('fx/fx.json');
  const kinds = ['splat', 'burn', 'drown'] as const;
  const W = Number(params.get('w') ?? 160);
  const H = Math.round(W * 0.56);
  const groundY = Math.round(H * 0.66);
  const k = Math.min(app.screen.width / (W * kinds.length), app.screen.height / H);
  const cells = kinds.map((kind, i) => {
    const terrain = new Terrain(W, H);
    if (kind !== 'drown') for (let y = groundY; y < H; y++) for (let x = 0; x < W; x++) terrain.mat[y * W + x] = MAT.SOIL;
    const cell = new Container();
    cell.position.set(i * W * k, 0);
    cell.scale.set(k);
    const back = new Graphics().rect(0, groundY, W, H - groundY).fill(kind === 'drown' ? 0x1d4a5c : 0x4a3a2a);
    const fx = new Fx(atlas, terrain);
    const rig = new CritterRig();
    rig.root.position.set(W / 2, groundY);
    const front = new Graphics();
    if (kind === 'drown') front.rect(0, groundY, W, H - groundY).fill({ color: 0x3a8fb0, alpha: 0.55 });
    const label = new Text({ text: kind, style: { fill: 0xe8eef0, fontSize: W / 30, fontFamily: 'system-ui' } });
    label.position.set(4, 4);
    cell.addChild(back, rig.root, front, fx.container, label);
    app.stage.addChild(cell);
    return { kind, fx, rig };
  });
  setCritterDetail((k * app.renderer.resolution * BODY_H) / RIG_HEIGHT);
  const view = { x: -1e5, y: -1e5, w: 0, h: 0 };
  const frozen = params.has('ft') ? Number(params.get('ft')) : null;
  let t = 0;
  const step = (dt: number) => {
    if (t === 0) for (const c of cells) c.fx.event({ type: 'sound', name: c.kind, x: W / 2, y: groundY });
    t += dt;
    const ticks = t * 1000 / TICK_MS;
    for (const c of cells) {
      c.rig.root.visible = ticks < DEATH_TICKS;
      poseCritter(c.rig, { state: c.kind, t: ticks, seed: 1, fuse: 0, climber: false }, 1);
      c.fx.update(dt, view);
    }
  };
  if (frozen !== null) {
    while (t < frozen) step(1 / 60);
    return;
  }
  app.ticker.add((tk) => {
    step(tk.deltaMS / 1000);
    if (t > 3) t = 0;
  });
}
