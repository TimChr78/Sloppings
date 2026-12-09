import { BufferImageSource, Container, Geometry, Mesh, Shader, type Texture } from 'pixi.js';
import type { Rect, Terrain } from '../sim/terrain';
import { FIELD_RANGE, packTerrain } from './terrain-field';

const CHUNK = 256;
/** Extra texels around each chunk so linear filtering is seamless across chunk borders. */
const APRON = 2;

export interface WorldStyle {
  rock: Texture;
  soil: Texture;
  lipTop: Texture;
  lipUnder: Texture;
  steel: Texture;
  plank: Texture;
  /** World px per texture repeat. */
  rockScale: number;
  soilScale: number;
  steelScale: number;
  /** Builder planks: world px per plank-texture repeat, and plank thickness. */
  plankSize: [number, number];
  /** World px per strip repeat (horizontal) and strip height (vertical). */
  lipTopSize: [number, number];
  lipUnderSize: [number, number];
  /** Strip row (0..1 from the top) that sits on the surface line. */
  lipTopSurface: number;
  lipUnderSurface: number;
}

const VERTEX = /* glsl */ `
in vec2 aPosition;
out vec2 vWorld;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vWorld = aPosition;
}`;

const FRAGMENT = /* glsl */ `
in vec2 vWorld;
out vec4 finalColor;
uniform sampler2D uField;
uniform sampler2D uRock;
uniform sampler2D uSoil;
uniform sampler2D uLipTop;
uniform sampler2D uLipUnder;
uniform sampler2D uSteel;
uniform sampler2D uPlank;
uniform vec2 uPlankP;
uniform vec2 uOrigin;
uniform vec2 uFieldSize;
uniform vec3 uScale;      // rock, soil, steel: world px per repeat
uniform vec4 uLipTopP;    // repeat width, height, surface row, unused
uniform vec4 uLipUnderP;

vec4 texel(vec2 w) {
  return texture(uField, (floor(w - uOrigin) + 0.5) / uFieldSize);
}

float matOf(vec4 f) { return floor(f.a * 255.0 / 32.0 + 0.01); }
float origOf(vec4 f) { return mod(floor(f.a * 255.0 / 16.0 + 0.01), 2.0); }

vec3 materialColor(float m, vec2 w) {
  vec3 rock = texture(uRock, w / uScale.x).rgb;
  if (m < 1.5) return texture(uSoil, w / uScale.y).rgb;                   // soil
  if (m < 2.5) return rock;                                               // rock
  if (m < 3.5) return texture(uSteel, w / uScale.z).rgb;                  // steel
  if (m < 4.5) {                                                          // builder plank
    vec4 p = texture(uPlank, w / uPlankP);
    return mix(vec3(0.24, 0.15, 0.08), p.rgb, p.a);                       // dark gaps at the bevelled ends
  }
  float arrow = step(0.5, fract((m < 5.5 ? w.x : -w.x) / 16.0 + abs(fract(w.y / 16.0) - 0.5)));
  return rock * mix(vec3(0.75, 0.62, 0.85), vec3(0.95, 0.85, 1.0), arrow * 0.5); // one-way
}

void main() {
  vec4 f = texel(vWorld);
  float m = matOf(f);
  // Air texels at an edge borrow a neighbour's material for the anti-aliased fringe.
  if (m < 0.5) {
    m = max(max(matOf(texel(vWorld + vec2(1.0, 0.0))), matOf(texel(vWorld - vec2(1.0, 0.0)))),
            max(matOf(texel(vWorld + vec2(0.0, 1.0))), matOf(texel(vWorld - vec2(0.0, 1.0)))));
  }
  float raw = texture(uField, (vWorld - uOrigin) / uFieldSize).r;
  float cov = smoothstep(0.3, 0.7, raw);

  vec3 col = materialColor(max(m, 1.0), vWorld);
  col *= 1.0 - 0.35 * (1.0 - smoothstep(0.55, 1.0, raw));               // darker rim at every edge
  float alpha = cov;

  // Dug tunnels: dark back wall of earth behind the hole.
  if (origOf(f) > 0.5 && f.r < 0.5) {
    vec3 back = texture(uSoil, vWorld / uScale.y * 1.3 + 0.37).rgb * vec3(0.34, 0.3, 0.28);
    col = mix(back, col, cov);
    alpha = 1.0;
  }

  // Hanging roots under natural overhangs.
  if (f.b > 0.0) {
    float d = f.b * 255.0 - 128.0;
    float dist = d + fract(vWorld.y) - 1.0;
    float v = uLipUnderP.z + dist / uLipUnderP.y;
    if (v > 0.0 && v < 1.0) {
      vec4 s = texture(uLipUnder, vec2(vWorld.x / uLipUnderP.x, clamp(v, 0.003, 0.997)));
      s *= smoothstep(1.0, 0.95, v); // the strip wraps vertically; fade before its far end
      col = mix(col, s.rgb, s.a);
      alpha = max(alpha, s.a);
    }
  }

  // Grass and moss on natural ledge tops.
  if (f.g > 0.0) {
    float d = f.g * 255.0 - 128.0;
    float dist = d - fract(vWorld.y);
    float v = uLipTopP.z - dist / uLipTopP.y;
    if (v > 0.0 && v < 1.0) {
      vec4 s = texture(uLipTop, vec2(vWorld.x / uLipTopP.x, clamp(v, 0.003, 0.997)));
      s *= smoothstep(0.0, 0.05, v);
      col = mix(col, s.rgb, s.a);
      alpha = max(alpha, s.a);
    }
  }

  finalColor = vec4(col * alpha, alpha);
}`;

interface Chunk {
  x: number;
  y: number;
  w: number;
  h: number;
  data: Uint8Array;
  source: BufferImageSource;
}

/** Draws terrain as shader-textured chunks; re-packs only chunks near changes. */
export class TerrainRenderer {
  readonly container = new Container();
  private readonly chunks: Chunk[] = [];

  constructor(
    private readonly terrain: Terrain,
    style: WorldStyle,
  ) {
    for (let y = 0; y < terrain.height; y += CHUNK) {
      for (let x = 0; x < terrain.width; x += CHUNK) {
        const w = Math.min(CHUNK, terrain.width - x);
        const h = Math.min(CHUNK, terrain.height - y);
        const fw = w + APRON * 2;
        const fh = h + APRON * 2;
        const data = new Uint8Array(fw * fh * 4);
        const source = new BufferImageSource({ resource: data, width: fw, height: fh, scaleMode: 'linear', format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha' });
        const chunk: Chunk = { x, y, w, h, data, source };
        this.pack(chunk);
        const geometry = new Geometry({
          attributes: { aPosition: new Float32Array([x, y, x + w, y, x + w, y + h, x, y + h]) },
          indexBuffer: [0, 1, 2, 0, 2, 3],
        });
        const shader = Shader.from({
          gl: { vertex: VERTEX, fragment: FRAGMENT },
          resources: {
            uField: source,
            uRock: style.rock.source,
            uSoil: style.soil.source,
            uLipTop: style.lipTop.source,
            uLipUnder: style.lipUnder.source,
            uSteel: style.steel.source,
            uPlank: style.plank.source,
            terrainUniforms: {
              uOrigin: { value: [x - APRON, y - APRON], type: 'vec2<f32>' },
              uFieldSize: { value: [fw, fh], type: 'vec2<f32>' },
              uScale: { value: [style.rockScale, style.soilScale, style.steelScale], type: 'vec3<f32>' },
              uPlankP: { value: style.plankSize, type: 'vec2<f32>' },
              uLipTopP: { value: [...style.lipTopSize, style.lipTopSurface, 0], type: 'vec4<f32>' },
              uLipUnderP: { value: [...style.lipUnderSize, style.lipUnderSurface, 0], type: 'vec4<f32>' },
            },
          },
        });
        this.container.addChild(new Mesh({ geometry, shader }));
        this.chunks.push(chunk);
      }
    }
    terrain.takeDirty();
  }

  /** Re-packs chunks affected by terrain changes since the last call. */
  sync(): void {
    const d = this.terrain.takeDirty();
    if (d) this.repack(d);
  }

  private repack(r: Rect): void {
    // Surface distances reach FIELD_RANGE px vertically; filtering reaches the apron horizontally.
    const x0 = r.x0 - APRON - 1;
    const x1 = r.x1 + APRON + 1;
    const y0 = r.y0 - FIELD_RANGE - APRON - 1;
    const y1 = r.y1 + FIELD_RANGE + APRON + 1;
    for (const c of this.chunks) {
      if (c.x + c.w <= x0 || c.x >= x1 || c.y + c.h <= y0 || c.y >= y1) continue;
      this.pack(c);
    }
  }

  private pack(c: Chunk): void {
    packTerrain(this.terrain, c.x - APRON, c.y - APRON, c.w + APRON * 2, c.h + APRON * 2, c.data);
    c.source.update();
  }

  destroy(): void {
    this.container.destroy({ children: true });
    for (const c of this.chunks) c.source.destroy();
  }
}
