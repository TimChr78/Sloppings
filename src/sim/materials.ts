/** Material IDs stored per sim pixel in the terrain mask. 0 is air. */
export const MAT = {
  AIR: 0,
  /** Diggable earth. */
  SOIL: 1,
  /** Diggable stone. Same rules as soil, rendered and sounded differently. */
  ROCK: 2,
  /** Indestructible: no skill or explosion removes it. */
  STEEL: 3,
  /** Placed by builders. Diggable. */
  PLANK: 4,
  /** Can only be bashed/mined by a critter heading left (explosions and diggers ignore direction). */
  ONEWAY_LEFT: 5,
  /** Can only be bashed/mined by a critter heading right. */
  ONEWAY_RIGHT: 6,
} as const;

export type MaterialId = (typeof MAT)[keyof typeof MAT];

export const MATERIAL_BY_NAME: Record<string, MaterialId> = {
  air: MAT.AIR,
  soil: MAT.SOIL,
  rock: MAT.ROCK,
  steel: MAT.STEEL,
  plank: MAT.PLANK,
  'oneway-left': MAT.ONEWAY_LEFT,
  'oneway-right': MAT.ONEWAY_RIGHT,
};

export function isSolidMat(m: number): boolean {
  return m !== MAT.AIR;
}

/**
 * Whether a carving move heading `dir` (-1 left, +1 right, 0 directionless:
 * digging and explosions) can remove material `m`.
 */
export function canClear(m: number, dir: number): boolean {
  switch (m) {
    case MAT.AIR:
    case MAT.STEEL:
      return false;
    case MAT.ONEWAY_LEFT:
      return dir <= 0;
    case MAT.ONEWAY_RIGHT:
      return dir >= 0;
    default:
      return true;
  }
}
