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
});
