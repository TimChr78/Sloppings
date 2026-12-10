import { Assets, type Texture } from 'pixi.js';
import { Atlas } from './atlas';
import type { BackdropLayer } from './backdrop';
import type { WorldStyle } from './terrain-renderer';

export interface WorldLook extends WorldStyle {
  /** Back to front. */
  backdrop: BackdropLayer[];
  /** Entrance, exit and other object art. */
  objects: Atlas;
  /** Optional out-of-focus foreground silhouette framing atlas. */
  foreground?: Atlas;
  /** Water: the surface strip and the body below it, both repeating sideways. */
  water: WaterArt;
  /** Fire: looping flame frames and the coal bed under them, all repeating sideways. */
  fire: FireArt;
}

export interface FireArt {
  frames: Texture[];
  base: Texture;
}

export interface WaterArt {
  surface: Texture;
  body: Texture;
}

const base = import.meta.env.BASE_URL;

async function load(path: string, repeat: boolean): Promise<Texture> {
  return Assets.load<Texture>({
    src: `${base}assets/${path}`,
    data: {
      addressMode: repeat ? 'repeat' : 'clamp-to-edge',
      autoGenerateMipmaps: true,
      scaleMode: 'linear',
      mipmapFilter: 'linear',
      maxAnisotropy: 4,
    },
  });
}

/**
 * Per-world terrain look. Scales are in sim px: the critter is 24 tall, so a
 * 200 px rock repeat shows boulders about two critters across.
 */
const STYLES: Record<string, () => Promise<WorldLook>> = {
  forest: async () => {
    const [rock, soil, steel, plank, lipTop, lipUnder, bgFar, bgMid, objects, foreground, waterSurface, waterBody, fire0, fire1, fire2, fire3, fireBase] = await Promise.all([
      load('forest/rock.webp', true),
      load('forest/soil.webp', true),
      load('forest/steel.webp', true),
      load('forest/plank.webp', true),
      load('forest/lip-top.webp', true),
      load('forest/lip-under.webp', true),
      load('forest/bg-far.webp', true),
      load('forest/bg-mid.webp', true),
      Atlas.load('forest/objects.json'),
      Atlas.load('forest/foreground.json'),
      load('forest/water-surface.webp', true),
      load('forest/water-body.webp', true),
      load('forest/fire-0.webp', true),
      load('forest/fire-1.webp', true),
      load('forest/fire-2.webp', true),
      load('forest/fire-3.webp', true),
      load('forest/fire-base.webp', true),
    ]);
    return {
      rock,
      soil,
      steel,
      plank,
      objects,
      foreground,
      water: { surface: waterSurface, body: waterBody },
      fire: { frames: [fire0, fire1, fire2, fire3], base: fireBase },
      lipTop,
      lipUnder,
      rockScale: 200,
      soilScale: 160,
      // Two big riveted panels per repeat: each a little over two critters tall.
      steelScale: 112,
      // One 3 px plank row; the board art is ~6.5x as long as thick.
      plankSize: [19.5, 3],
      // 2048x512 strips: 18 px tall grass band repeating every 72 px.
      lipTopSize: [72, 18],
      lipTopSurface: 0.7,
      lipUnderSize: [160, 40],
      lipUnderSurface: 0.28,
      backdrop: [
        { texture: bgFar, parallax: 0.12, parallaxY: 0.04, heightFrac: 1.12, tint: 0xc8d2c8 },
        { texture: bgMid, parallax: 0.35, parallaxY: 0.12, heightFrac: 1.0, tint: 0xa9b6a8 },
      ],
    };
  },
};

const cache = new Map<string, Promise<WorldLook>>();

export function worldStyle(world: string): Promise<WorldLook> {
  const key = world in STYLES ? world : 'forest';
  let p = cache.get(key);
  if (!p) {
    p = STYLES[key]();
    cache.set(key, p);
  }
  return p;
}
