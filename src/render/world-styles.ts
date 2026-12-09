import { Assets, type Texture } from 'pixi.js';
import type { WorldStyle } from './terrain-renderer';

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
const STYLES: Record<string, () => Promise<WorldStyle>> = {
  forest: async () => {
    const [rock, soil, lipTop, lipUnder] = await Promise.all([
      load('forest/rock.webp', true),
      load('forest/soil.webp', true),
      load('forest/lip-top.webp', true),
      load('forest/lip-under.webp', true),
    ]);
    return {
      rock,
      soil,
      lipTop,
      lipUnder,
      rockScale: 200,
      soilScale: 160,
      // 2048x512 strips: 18 px tall grass band repeating every 72 px.
      lipTopSize: [72, 18],
      lipTopSurface: 0.7,
      lipUnderSize: [160, 40],
      lipUnderSurface: 0.28,
    };
  },
};

const cache = new Map<string, Promise<WorldStyle>>();

export function worldStyle(world: string): Promise<WorldStyle> {
  const key = world in STYLES ? world : 'forest';
  let p = cache.get(key);
  if (!p) {
    p = STYLES[key]();
    cache.set(key, p);
  }
  return p;
}
