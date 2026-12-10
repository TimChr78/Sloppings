import { describe, expect, it } from 'vitest';
import { MAT } from '../src/sim/materials';
import { Terrain } from '../src/sim/terrain';
import { NO_SURFACE, packTerrain } from '../src/render/terrain-field';

/** One column, ledge of soil rows 10..19, air elsewhere. */
function ledge(): Terrain {
  const t = new Terrain(1, 40);
  for (let y = 10; y < 20; y++) t.set(0, y, MAT.SOIL);
  t.sealOriginal();
  return t;
}

function field(t: Terrain) {
  const out = new Uint8Array(t.width * t.height * 4);
  packTerrain(t, 0, 0, t.width, t.height, out);
  const at = (y: number) => ({ r: out[y * 4], top: out[y * 4 + 1], under: out[y * 4 + 2], a: out[y * 4 + 3] });
  return at;
}

describe('terrain field', () => {
  it('encodes distance to the top surface above and below it', () => {
    const at = field(ledge());
    expect(at(9).top).toBe(129); // 1 px above the surface
    expect(at(5).top).toBe(133);
    expect(at(10).top).toBe(128); // the surface row itself
    expect(at(15).top).toBe(123); // 5 px deep
    expect(at(25).top).toBe(NO_SURFACE); // below the ledge: no top surface above through air
  });

  it('encodes distance to the underside', () => {
    const at = field(ledge());
    expect(at(19).under).toBe(128);
    expect(at(20).under).toBe(129);
    expect(at(30).under).toBe(139);
    expect(at(12).under).toBe(121);
    expect(at(5).under).toBe(NO_SURFACE);
  });

  it('packs solidity, material and original flag', () => {
    const at = field(ledge());
    expect(at(12).r).toBe(255);
    expect(at(12).a).toBe(MAT.SOIL * 32 + 16);
    expect(at(5).r).toBe(0);
    expect(at(5).a).toBe(0);
  });

  it('does not treat tunnel floors or planks as natural surfaces', () => {
    const t = ledge();
    t.carveRect(0, 10, 1, 4, 0); // dig 4 rows off the top: new floor at 14 faces dug air
    t.fill(0, 30, 1, 2, MAT.PLANK);
    const at = field(t);
    expect(at(14).top).toBe(NO_SURFACE);
    expect(at(12).top).toBe(NO_SURFACE);
    expect(at(30).top).toBe(NO_SURFACE);
    expect(at(12).a).toBe(16); // dug: air, originally solid
  });

  it('does not sprout grass or hanging roots on steel surfaces', () => {
    const t = new Terrain(1, 40);
    for (let y = 10; y < 20; y++) t.set(0, y, MAT.STEEL);
    t.sealOriginal();
    const at = field(t);
    expect(at(10).top).toBe(NO_SURFACE);
    expect(at(9).top).toBe(NO_SURFACE);
    expect(at(19).under).toBe(NO_SURFACE);
    expect(at(20).under).toBe(NO_SURFACE);
  });
});

describe('repackChange', () => {
  it('matches a full re-pack after digs, chunk borders and aprons included', async () => {
    const { readFileSync } = await import('node:fs');
    const { World } = await import('../src/sim/world');
    const { repackChange } = await import('../src/render/terrain-field');
    const t = new World(JSON.parse(readFileSync('levels/forest-01.json', 'utf8'))).terrain;
    // 256 px chunks with a 2 px apron, as the renderer lays them out.
    const chunks: { ox: number; oy: number; fw: number; fh: number; data: Uint8Array }[] = [];
    for (let y = 0; y < t.height; y += 256)
      for (let x = 0; x < t.width; x += 256) {
        const fw = Math.min(256, t.width - x) + 4;
        const fh = Math.min(256, t.height - y) + 4;
        const data = new Uint8Array(fw * fh * 4);
        packTerrain(t, x - 2, y - 2, fw, fh, data);
        chunks.push({ ox: x - 2, oy: y - 2, fw, fh, data });
      }
    t.takeDirty();
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
    for (let i = 0; i < 40; i++) {
      // Holes near chunk borders (x and y multiples of 256) as well as anywhere.
      const cx = i % 2 ? 256 * (1 + rnd(2)) + rnd(9) - 4 : rnd(t.width);
      let cy = i % 3 ? 256 + rnd(9) - 4 : rnd(t.height);
      // Every other hole bites into a natural top surface, whose grass field reaches far up and down.
      if (i % 2 === 0) for (cy = 0; cy < t.height - 1 && !t.isSolid(cx, cy); cy++);
      if (i % 4 === 3) t.fill(cx, cy, 12, 3, MAT.PLANK);
      else t.carveDisc(cx, cy, 3 + rnd(8), 0);
      const r = t.takeDirty();
      if (r) for (const c of chunks) repackChange(t, r, c.ox, c.oy, c.fw, c.fh, c.data);
    }
    for (const c of chunks) {
      const fresh = new Uint8Array(c.data.length);
      packTerrain(t, c.ox, c.oy, c.fw, c.fh, fresh);
      expect(Buffer.from(c.data).equals(Buffer.from(fresh))).toBe(true);
    }
  });
});
