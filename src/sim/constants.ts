/**
 * Simulation constants. Everything is in sim pixels and ticks, and is
 * expressed relative to the critter's body so the scale can be retuned.
 */
export const TICK_RATE = 40;
export const TICK_MS = 1000 / TICK_RATE;

/** Critter body: feet at y, body occupies rows y-BODY_H .. y-1. */
export const BODY_H = 24;
export const BODY_HALF_W = 5;

export const MAX_STEP_UP = 12;
export const MAX_STEP_DOWN = 10;
/** Walkers step over cracks up to this wide instead of falling in. */
export const MAX_GAP = 2;

export const FALL_SPEED = 3;
export const FLOAT_SPEED = 1;
/** Ticks of free fall before a floater's umbrella opens. */
export const FLOAT_OPEN_TICKS = 10;
/** Falls longer than this (sim px) are fatal for non-floaters. */
export const SPLAT_HEIGHT = 150;

/** Climbers move up 1 px every CLIMB_PERIOD ticks. */
export const CLIMB_PERIOD = 2;
export const HOIST_TICKS = 12;

/** A blocker turns walkers whose centre comes within this distance in front of it. */
export const BLOCK_RADIUS = 14;

export const BUILD_PERIOD = 32;
export const PLANKS_PER_BUILD = 12;
export const PLANK_W = 16;
export const PLANK_H = 3;
export const BUILD_ADVANCE = 4;
export const BUILD_RISE = 2;

export const BASH_PERIOD = 20;
/** Tunnel height carved by a basher. */
export const BASH_H = 22;
/** How far past the body edge one swing reaches. */
export const BASH_REACH = 9;
/** Pixels advanced per swing cycle. */
export const BASH_ADVANCE = 6;
/** Extra look-ahead used to decide whether there is still something to bash. */
export const BASH_LOOK = 6;

export const MINE_PERIOD = 32;
export const MINE_RADIUS = 13;
export const MINE_ADVANCE_X = 4;
export const MINE_ADVANCE_Y = 2;

export const DIG_PERIOD = 8;
export const DIG_HALF_W = 8;

export const BOMB_FUSE_TICKS = 5 * TICK_RATE;
export const OH_NO_TICKS = 40;
export const EXPLODE_RADIUS = 30;

export const DEATH_TICKS = 40;
export const EXIT_TICKS = 20;
export const SHRUG_TICKS = 20;
/** Delay before the first critter is released. */
export const FIRST_RELEASE_TICKS = TICK_RATE;

/** Release rate 1..99 maps to an interval between releases of 128..10 ticks. */
export function releaseInterval(rate: number): number {
  const r = Math.max(1, Math.min(99, Math.round(rate)));
  return 128 - Math.floor(((r - 1) * 118) / 98);
}
