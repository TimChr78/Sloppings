import { describe, expect, it } from 'vitest';
import * as C from '../src/sim/constants';
import { MAT } from '../src/sim/materials';
import { drop, H, makeWorld, rect, run } from './helpers';

const FLOOR_Y = 200;
const floor = rect(0, FLOOR_Y, 600, 40);
/** Side walls keep long-running critters from walking off the floor. */
const walls = [rect(0, 0, 10, FLOOR_Y), rect(590, 0, 10, FLOOR_Y)];

describe('walking', () => {
  it('steps up ledges up to MAX_STEP_UP and turns at taller walls', () => {
    const w = makeWorld({
      terrain: [floor, rect(150, FLOOR_Y - C.MAX_STEP_UP, 40, C.MAX_STEP_UP), rect(260, FLOOR_Y - 40, 20, 40)],
    });
    const c = drop(w, 100, FLOOR_Y);
    run(w, 200);
    expect(c.y).toBe(FLOOR_Y); // climbed up the step and back down
    run(w, 400);
    expect(c.dir).toBe(-1); // turned at the wall
    expect(c.x).toBeLessThan(260);
  });

  it('steps down small drops and falls off larger ones', () => {
    const w = makeWorld({ terrain: [rect(0, FLOOR_Y, 200, 40), rect(200, FLOOR_Y + 8, 100, 40), rect(300, FLOOR_Y + 60, 300, 40)] });
    const c = drop(w, 190, FLOOR_Y);
    run(w, 20);
    expect(c.state).toBe('walk');
    expect(c.y).toBe(FLOOR_Y + 8);
    run(w, 200);
    expect(c.y).toBe(FLOOR_Y + 60);
    expect(c.state).toBe('walk');
  });
});

describe('falling', () => {
  it('survives falls up to SPLAT_HEIGHT and splats beyond', () => {
    const safe = makeWorld({ terrain: [floor] });
    const a = drop(safe, 100, FLOOR_Y - C.SPLAT_HEIGHT, 1, 'fall');
    run(safe, 80);
    expect(a.state).toBe('walk');

    const fatal = makeWorld({ terrain: [floor] });
    const b = drop(fatal, 100, FLOOR_Y - C.SPLAT_HEIGHT - 4, 1, 'fall');
    run(fatal, 80);
    expect(['splat', 'dead']).toContain(b.state);
  });

  it('floaters survive any height and fall slower', () => {
    const w = makeWorld({ terrain: [rect(0, 280, 600, 20)] });
    const c = drop(w, 100, 10, 1, 'fall');
    c.floater = true;
    run(w, 60);
    expect(c.state).toBe('float');
    run(w, 400);
    expect(c.state).toBe('walk');
  });

  it('dies when falling out of the level', () => {
    const w = makeWorld({ terrain: [] });
    const c = drop(w, 100, 10, 1, 'fall');
    run(w, 200);
    expect(c.state).toBe('dead');
    expect(w.result?.won).toBe(true); // required 0
  });
});

describe('climber', () => {
  it('climbs a wall and hoists onto the plateau', () => {
    const w = makeWorld({ terrain: [floor, rect(200, FLOOR_Y - 80, 200, 80)] });
    const c = drop(w, 150, FLOOR_Y);
    c.climber = true;
    run(w, 60);
    expect(c.state).toBe('climb');
    run(w, 250);
    expect(c.y).toBe(FLOOR_Y - 80);
    expect(c.x).toBeGreaterThan(200);
    expect(c.state).toBe('walk');
  });

  it('lets go under an overhang and falls back', () => {
    const w = makeWorld({ terrain: [floor, rect(200, FLOOR_Y - 120, 40, 120), rect(170, FLOOR_Y - 120, 30, 10)] });
    const c = drop(w, 150, FLOOR_Y);
    c.climber = true;
    run(w, 400);
    expect(c.dir).toBe(-1);
    expect(c.y).toBe(FLOOR_Y);
  });
});

describe('blocker', () => {
  it('turns walkers coming from either side', () => {
    const w = makeWorld({ terrain: [floor, rect(0, 100, 10, 100), rect(590, 100, 10, 100)] });
    const blocker = drop(w, 300, FLOOR_Y);
    expect(w.assign(blocker.id, 'blocker')).toBe(true);
    const left = drop(w, 200, FLOOR_Y, 1);
    const right = drop(w, 400, FLOOR_Y, -1);
    run(w, 1200);
    expect(left.x).toBeLessThan(300);
    expect(right.x).toBeGreaterThan(300);
    expect(blocker.state).toBe('block');
  });
});

describe('builder', () => {
  it('builds a 12-plank staircase and shrugs', () => {
    const w = makeWorld({ terrain: [floor] });
    const c = drop(w, 100, FLOOR_Y);
    w.assign(c.id, 'builder');
    run(w, C.BUILD_PERIOD * C.PLANKS_PER_BUILD + 5);
    expect(c.state).toBe('shrug');
    expect(c.planks).toBe(C.PLANKS_PER_BUILD);
    expect(c.y).toBe(FLOOR_Y - C.BUILD_RISE * C.PLANKS_PER_BUILD);
    expect(w.terrain.get(c.x, c.y)).toBe(MAT.PLANK);
  });

  it('bridges a gap that walkers can then cross', () => {
    const w = makeWorld({ terrain: [rect(0, FLOOR_Y, 200, 40), rect(240, FLOOR_Y - 20, 360, 60), ...walls] });
    const c = drop(w, 180, FLOOR_Y);
    w.assign(c.id, 'builder');
    run(w, 900);
    expect(c.x).toBeGreaterThan(260);
    expect(c.state).toBe('walk');
  });

  it('turns back when the stairs hit a wall', () => {
    const w = makeWorld({ terrain: [floor, rect(140, FLOOR_Y - 100, 20, 100)] });
    const c = drop(w, 110, FLOOR_Y);
    w.assign(c.id, 'builder');
    run(w, C.BUILD_PERIOD * 8);
    expect(c.state).toBe('walk');
    expect(c.dir).toBe(-1);
  });
});

describe('basher', () => {
  it('tunnels through a wall and walks on', () => {
    const w = makeWorld({ terrain: [floor, ...walls, rect(200, FLOOR_Y - 60, 60, 60)] });
    const c = drop(w, 180, FLOOR_Y);
    run(w, 15);
    w.assign(c.id, 'basher');
    run(w, 300);
    expect(c.x).toBeGreaterThan(270);
    expect(c.y).toBe(FLOOR_Y);
    // the tunnel is open at body height, roof intact
    expect(w.terrain.isSolid(230, FLOOR_Y - 10)).toBe(false);
    expect(w.terrain.isSolid(230, FLOOR_Y - 50)).toBe(true);
  });

  it('stops at steel', () => {
    const w = makeWorld({ terrain: [floor, ...walls, rect(200, FLOOR_Y - 60, 30, 60), rect(230, FLOOR_Y - 60, 30, 60, 'steel')] });
    const c = drop(w, 180, FLOOR_Y);
    run(w, 15);
    w.assign(c.id, 'basher');
    run(w, 600);
    expect(c.x).toBeLessThan(230);
    expect(c.state).toBe('walk');
  });

  it('cannot bash a one-way wall from the wrong side', () => {
    const w = makeWorld({ terrain: [floor, rect(200, FLOOR_Y - 60, 60, 60, 'oneway-left')] });
    const c = drop(w, 180, FLOOR_Y);
    run(w, 15);
    w.assign(c.id, 'basher');
    run(w, 300);
    expect(c.x).toBeLessThan(205);

    const w2 = makeWorld({ terrain: [floor, rect(200, FLOOR_Y - 60, 60, 60, 'oneway-left')] });
    const d = drop(w2, 280, FLOOR_Y, -1);
    run(w2, 15);
    w2.assign(d.id, 'basher');
    run(w2, 600);
    expect(d.x).toBeLessThan(190);
  });
});

describe('miner', () => {
  it('mines diagonally down through the ground', () => {
    const w = makeWorld({ terrain: [rect(0, FLOOR_Y, 600, 100)] });
    const c = drop(w, 100, FLOOR_Y);
    w.assign(c.id, 'miner');
    run(w, C.MINE_PERIOD * 10);
    expect(c.state).toBe('mine');
    expect(c.x).toBeGreaterThan(130);
    expect(c.y).toBeGreaterThan(FLOOR_Y + 15);
  });
});

describe('digger', () => {
  it('digs straight down through soil and falls out the bottom', () => {
    const w = makeWorld({ terrain: [rect(0, FLOOR_Y, 600, 30), rect(0, 280, 600, 20, 'steel')] });
    const c = drop(w, 100, FLOOR_Y);
    w.assign(c.id, 'digger');
    run(w, C.DIG_PERIOD * 35);
    expect(c.y).toBe(280);
    expect(c.state).toBe('walk');
  });

  it('stops at steel', () => {
    const w = makeWorld({ terrain: [rect(0, FLOOR_Y, 600, 10), rect(0, FLOOR_Y + 10, 600, 30, 'steel')] });
    const c = drop(w, 100, FLOOR_Y);
    w.assign(c.id, 'digger');
    run(w, C.DIG_PERIOD * 14);
    // dug a 10 px pit, stopped on steel, and the steel is untouched
    expect(w.terrain.isSolid(100, FLOOR_Y + 5)).toBe(false);
    expect(w.terrain.get(100, FLOOR_Y + 10)).toBe(MAT.STEEL);
    expect(c.state).toBe('walk');
  });
});

describe('bomber', () => {
  it('counts down, explodes and leaves a crater', () => {
    const w = makeWorld({ terrain: [floor, rect(0, 100, 10, 100), rect(590, 100, 10, 100)] });
    const c = drop(w, 300, FLOOR_Y);
    w.assign(c.id, 'bomber');
    run(w, C.BOMB_FUSE_TICKS + C.OH_NO_TICKS + 2);
    expect(c.state).toBe('dead');
    const cx = c.x;
    expect(w.terrain.isSolid(cx, FLOOR_Y + 5)).toBe(false);
    expect(w.terrain.isSolid(cx, FLOOR_Y + 35)).toBe(true);
  });

  it('cannot destroy steel', () => {
    const w = makeWorld({ terrain: [rect(0, FLOOR_Y, 600, 40, 'steel')] });
    const c = drop(w, 300, FLOOR_Y);
    w.assign(c.id, 'bomber');
    run(w, C.BOMB_FUSE_TICKS + C.OH_NO_TICKS + 2);
    expect(w.terrain.isSolid(c.x, FLOOR_Y)).toBe(true);
  });
});

describe('objects', () => {
  it('saves critters reaching the exit', () => {
    const w = makeWorld({ terrain: [floor], objects: [{ type: 'exit', x: 200, y: FLOOR_Y - H, w: 20, h: H }] });
    drop(w, 150, FLOOR_Y);
    run(w, 200);
    expect(w.saved).toBe(1);
    expect(w.result?.won).toBe(true);
  });

  it('drowns critters in water', () => {
    const w = makeWorld({ terrain: [rect(0, FLOOR_Y, 200, 40), rect(200, FLOOR_Y + 30, 400, 10)], objects: [{ type: 'water', x: 200, y: FLOOR_Y + 10, w: 400, h: 20 }] });
    const c = drop(w, 190, FLOOR_Y);
    run(w, 40);
    expect(['drown', 'dead']).toContain(c.state);
  });

  it('traps kill one walker, then need to reset', () => {
    const w = makeWorld({ terrain: [floor], objects: [{ type: 'trap', x: 200, y: FLOOR_Y - H, w: 10, h: H, cooldown: 3 }] });
    const a = drop(w, 180, FLOOR_Y);
    const b = drop(w, 170, FLOOR_Y);
    run(w, 60);
    expect(a.state).toBe('dead');
    expect(b.state).toBe('walk');
    expect(b.x).toBeGreaterThan(210);
  });
});

describe('release and nuke', () => {
  it('maps release rate to interval monotonically', () => {
    expect(C.releaseInterval(1)).toBe(128);
    expect(C.releaseInterval(99)).toBe(10);
    for (let r = 2; r <= 99; r++) expect(C.releaseInterval(r)).toBeLessThanOrEqual(C.releaseInterval(r - 1));
  });

  it('nuke stops releases and blows everyone up', () => {
    const w = makeWorld({ terrain: [floor, rect(0, 100, 10, 100), rect(590, 100, 10, 100)] });
    for (let i = 0; i < 5; i++) drop(w, 100 + i * 60, FLOOR_Y);
    w.nuke();
    run(w, C.BOMB_FUSE_TICKS + C.OH_NO_TICKS + 20);
    expect(w.alive).toBe(0);
    expect(w.result).not.toBeNull();
  });
});
