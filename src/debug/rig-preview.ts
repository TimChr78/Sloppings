import { Application, Container, Graphics, Text } from 'pixi.js';
import type { CritterState } from '../sim/critter';
import { poseCritter } from '../render/critter-anims';
import { CritterRig, loadCritterAtlas, RIG_HEIGHT, setCritterDetail, type BoneName } from '../render/critter-rig';
import { BODY_H, TICK_MS } from '../sim/constants';

const STATES: { state: CritterState; label: string; loop: number; fuse?: boolean }[] = [
  { state: 'walk', label: 'walk', loop: 80 },
  { state: 'walk', label: 'walk + bomb', loop: 80, fuse: true },
  { state: 'fall', label: 'fall', loop: 60 },
  { state: 'float', label: 'float', loop: 160 },
  { state: 'climb', label: 'climb', loop: 96 },
  { state: 'hoist', label: 'hoist', loop: 24 },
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
      poseCritter(it.rig, { state: it.def.state, t: tt, seed: it.seed, fuse: it.def.fuse ? 100 : 0, climber: false }, facing, size / BODY_H);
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
