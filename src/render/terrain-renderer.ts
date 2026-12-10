import { BufferImageSource, Container, Geometry, Mesh, Shader, type Texture } from 'pixi.js';
import type { Rect, Terrain } from '../sim/terrain';
import { packTerrain, repackChange } from './terrain-field';

const CHUNK = 256;
/** Extra texels around each chunk so multi-tap material blending and bevels are seamless across chunk borders. */
const APRON = 8;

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
uniform float uTime;

vec4 texel(vec2 w) {
  return texture(uField, (floor(w - uOrigin) + 0.5) / uFieldSize);
}

float solidSample(vec2 w) {
  return texture(uField, (w - uOrigin) / uFieldSize).r;
}

float matOf(vec4 f) { return floor(f.a * 255.0 / 32.0 + 0.01); }
float origOf(vec4 f) { return mod(floor(f.a * 255.0 / 16.0 + 0.01), 2.0); }

// Fast procedural value noise for organic material seams and anti-tiling variation.
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2(vec2 p) {
  return noise2(p) * 0.65 + noise2(p * 2.13 + vec2(17.1, 31.7)) * 0.35;
}

vec3 oneWayColor(vec3 rock, float m, vec2 w) {
  // Smooth carved directional stone chevrons with a subtle animated shimmer in the allowed direction.
  float dir = m < 5.5 ? 1.0 : -1.0;
  float cy = abs(fract(w.y / 18.0) - 0.5) * 2.0;
  float cx = fract((dir * w.x) / 18.0 + cy * 0.45);
  float chev = smoothstep(0.18, 0.30, cx) * (1.0 - smoothstep(0.46, 0.58, cx));
  float wave = 0.65 + 0.35 * sin(dir * w.x * 0.12 + uTime * 2.8);
  vec3 baseStone = rock * vec3(0.86, 0.90, 0.96);
  vec3 runeGlow = vec3(0.58, 0.92, 0.84) * (0.42 + 0.28 * wave);
  return mix(baseStone, baseStone * 0.72 + runeGlow, chev * 0.85);
}

void main() {
  vec4 f = texel(vWorld);
  float m = matOf(f);
  // Air texels at an edge borrow a neighbour's material for the anti-aliased fringe.
  if (m < 0.5) {
    m = max(max(matOf(texel(vWorld + vec2(1.0, 0.0))), matOf(texel(vWorld - vec2(1.0, 0.0)))),
            max(matOf(texel(vWorld + vec2(0.0, 1.0))), matOf(texel(vWorld - vec2(0.0, 1.0)))));
  }
  bool isSteel = abs(m - 3.0) < 0.5;
  bool isPlank = abs(m - 4.0) < 0.5;
  bool isOneWay = m > 4.5;

  float raw = solidSample(vWorld);
  float microN = noise2(vWorld * 0.48);
  float seamN = fbm2(vWorld * 0.13);
  float macroN = fbm2(vWorld * 0.017);

  // Subtle hand-chiseled edge roughness on natural soil/rock; steel and planks stay crisp.
  float edgeJitter = (isSteel || isPlank) ? 0.0 : (microN - 0.5) * 0.22;
  float cov = smoothstep(0.32, 0.68, raw + edgeJitter);

  // 8-tap neighborhood survey (inner + outer rings) for organic material transitions,
  // steel contact shadows, dug-edge bevels and tunnel ambient occlusion.
  float wSoil = 0.0;
  float wRock = 0.0;
  float wSteel = 0.0;
  float wSteelNear = 0.0;
  float wDug = 0.0;
  float wSolid = 0.0;

  vec2 jitter = (vec2(seamN, noise2(vWorld * 0.13 + vec2(41.3, 19.7))) - 0.5) * 2.2;
  vec2 taps[8];
  taps[0] = vec2( 2.4,  0.0);
  taps[1] = vec2(-2.4,  0.0);
  taps[2] = vec2( 0.0,  2.4);
  taps[3] = vec2( 0.0, -2.4);
  taps[4] = vec2( 4.2,  4.2);
  taps[5] = vec2(-4.2,  4.2);
  taps[6] = vec2( 4.2, -4.2);
  taps[7] = vec2(-4.2, -4.2);

  for (int i = 0; i < 8; i++) {
    vec4 nf = texel(vWorld + taps[i] + (i >= 4 ? jitter : vec2(0.0)));
    float nm = matOf(nf);
    float wt = i < 4 ? 1.4 : 0.85;
    if (nm > 0.5) wSolid += wt;
    if (abs(nm - 1.0) < 0.5) wSoil += wt;
    else if (abs(nm - 2.0) < 0.5) wRock += wt;
    else if (abs(nm - 3.0) < 0.5) {
      wSteel += wt;
      if (i < 4) wSteelNear += 1.0;
    }
    if (nf.r < 0.5 && origOf(nf) > 0.5) wDug += wt;
  }
  float totalW = 4.0 * 1.4 + 4.0 * 0.85;

  // Base textures with subtle low-frequency macro variation to break up large cliff tiling.
  vec3 rockTex = texture(uRock, vWorld / uScale.x).rgb;
  vec3 soilTex = texture(uSoil, vWorld / uScale.y).rgb;
  vec3 macroTint = mix(vec3(0.92, 0.95, 0.90), vec3(1.07, 1.03, 0.97), macroN);
  rockTex *= macroTint;
  soilTex *= mix(vec3(0.93, 0.91, 0.89), vec3(1.07, 1.04, 1.00), macroN);

  vec3 col;
  if (isSteel) {
    col = texture(uSteel, vWorld / uScale.z).rgb;
    // Crisp metallic bevel along steel edges (whether meeting air, rock or soil).
    float steelFill = wSteelNear * 0.25;
    float sL = abs(matOf(texel(vWorld + vec2(-2.0, 0.0))) - 3.0) < 0.5 ? 1.0 : 0.0;
    float sR = abs(matOf(texel(vWorld + vec2( 2.0, 0.0))) - 3.0) < 0.5 ? 1.0 : 0.0;
    float sU = abs(matOf(texel(vWorld + vec2( 0.0,-2.0))) - 3.0) < 0.5 ? 1.0 : 0.0;
    float sD = abs(matOf(texel(vWorld + vec2( 0.0, 2.0))) - 3.0) < 0.5 ? 1.0 : 0.0;
    float hi = clamp((1.0 - sL) + (1.0 - sU), 0.0, 1.0);
    float lo = clamp((1.0 - sR) + (1.0 - sD), 0.0, 1.0);
    col += vec3(0.14, 0.16, 0.18) * hi * (1.0 - steelFill * 0.5);
    col *= 1.0 - 0.32 * lo;
  } else if (isPlank) {
    vec4 pl = texture(uPlank, vWorld / uPlankP);
    col = mix(vec3(0.24, 0.15, 0.08), pl.rgb, pl.a);
    // Crisp top sunlight & bottom underside shadow on builder stairs.
    float upAir = 1.0 - solidSample(vWorld + vec2(0.0, -1.5));
    float dnAir = 1.0 - solidSample(vWorld + vec2(0.0,  1.5));
    col += vec3(0.12, 0.09, 0.05) * upAir;
    col *= 1.0 - 0.34 * dnAir;
  } else if (isOneWay) {
    col = oneWayColor(rockTex, m, vWorld);
  } else {
    // Organic Soil <-> Rock height-blended transition: boulders protrude into earth,
    // soil fills the crevices between stones, with subtle AO along the seam.
    float orgSum = wSoil + wRock;
    if (wSoil > 0.01 && wRock > 0.01) {
      // Bias slightly toward center pixel's own material so thin pillars keep their identity.
      float centerBias = abs(m - 2.0) < 0.5 ? 0.14 : -0.14;
      float rockFrac = clamp(wRock / orgSum + centerBias, 0.0, 1.0);
      float rockHeight = dot(rockTex, vec3(0.32, 0.48, 0.20));
      float blend = smoothstep(0.22, 0.78, rockFrac + (rockHeight - 0.44) * 0.72 + (seamN - 0.5) * 0.24);
      col = mix(soilTex, rockTex, blend);
      // Soft earthy crevice darkening along the rock-soil contact seam.
      float seamAO = 1.0 - abs(blend * 2.0 - 1.0);
      col *= 1.0 - 0.18 * seamAO;
    } else {
      col = abs(m - 2.0) < 0.5 ? rockTex : soilTex;
    }

    // Contact shadow where natural earth/rock meets embedded steel plates.
    if (wSteel > 0.01) {
      float steelProx = clamp(wSteel / (totalW * 0.55), 0.0, 1.0);
      col *= mix(1.0, 0.62, steelProx * steelProx);
    }

    // Freshly dug rim: reveal darker earthy cross-section along carved tunnel borders.
    float dugRim = clamp(wDug / (totalW * 0.48), 0.0, 1.0);
    if (dugRim > 0.01) {
      vec3 cutSoil = soilTex * vec3(0.76, 0.68, 0.60);
      col = mix(col, cutSoil, dugRim * (abs(m - 2.0) < 0.5 ? 0.52 : 0.32));
    }
  }

  // 2.5D directional relief lighting from the solid-field gradient (key light from top-left).
  float rL = solidSample(vWorld + vec2(-2.2, 0.0));
  float rR = solidSample(vWorld + vec2( 2.2, 0.0));
  float rU = solidSample(vWorld + vec2( 0.0,-2.2));
  float rD = solidSample(vWorld + vec2( 0.0, 2.2));
  vec2 grad = vec2(rR - rL, rD - rU);
  float edgeMag = clamp(length(grad) * 1.15, 0.0, 1.0);
  if (edgeMag > 0.01 && !isSteel && !isPlank) {
    vec2 nrm = normalize(-grad + vec2(0.0001));
    float ndl = dot(nrm, normalize(vec2(-0.65, -0.76)));
    // Warm sunlit upper-left bevel, cool shadow on undersides and right cliffs.
    col += vec3(0.11, 0.10, 0.06) * max(0.0, ndl) * edgeMag;
    col *= 1.0 - 0.24 * max(0.0, -ndl) * edgeMag;
  }

  // Dark contour rim right at the silhouette edge so terrain pops crisply off the hazy forest backdrop.
  col *= 1.0 - 0.32 * (1.0 - smoothstep(0.52, 0.98, raw));
  float alpha = cov;

  // Dug tunnels: shadowed back-wall earth with interior ambient occlusion near solid walls.
  if (origOf(f) > 0.5 && f.r < 0.5) {
    vec3 backTex = texture(uSoil, vWorld / uScale.y * 1.25 + vec2(0.37, 0.19)).rgb;
    float wallAO = clamp(wSolid / (totalW * 0.65), 0.0, 1.0);
    // Deeper shadow right up against the solid tunnel walls; slightly lighter in open cavern interiors.
    vec3 back = backTex * mix(vec3(0.35, 0.31, 0.29), vec3(0.19, 0.16, 0.16), wallAO);
    col = mix(back, col, cov);
    alpha = 1.0;
  }

  // Hanging roots under natural overhangs, with gentle breeze sway at the dangling tips.
  if (f.b > 0.0) {
    float d = f.b * 255.0 - 128.0;
    float dist = d + fract(vWorld.y) - 1.0;
    float v = uLipUnderP.z + dist / uLipUnderP.y;
    if (v > 0.0 && v < 1.0) {
      float sway = max(0.0, dist) * 0.08 * sin(uTime * 1.3 + vWorld.x * 0.045);
      vec4 s = texture(uLipUnder, vec2((vWorld.x + sway) / uLipUnderP.x, clamp(v, 0.003, 0.997)));
      s *= smoothstep(1.0, 0.94, v);
      col = mix(col, s.rgb, s.a);
      alpha = max(alpha, s.a);
    }
  }

  // Grass and moss on natural ledge tops, with gentle breeze sway on blade tips.
  if (f.g > 0.0) {
    float d = f.g * 255.0 - 128.0;
    float dist = d - fract(vWorld.y);
    float v = uLipTopP.z - dist / uLipTopP.y;
    if (v > 0.0 && v < 1.0) {
      float sway = max(0.0, dist) * 0.11 * sin(uTime * 1.7 + vWorld.x * 0.06);
      vec4 s = texture(uLipTop, vec2((vWorld.x + sway) / uLipTopP.x, clamp(v, 0.003, 0.997)));
      s *= smoothstep(0.0, 0.06, v);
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
  shader: Shader;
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
              uTime: { value: 0, type: 'f32' },
            },
          },
        });
        const chunk: Chunk = { x, y, w, h, data, source, shader };
        this.pack(chunk);
        this.container.addChild(new Mesh({ geometry, shader }));
        this.chunks.push(chunk);
      }
    }
    terrain.takeDirty();
  }

  /** Advances subtle animated foliage sway and one-way shimmer (seconds of game time). */
  setTime(seconds: number): void {
    for (const c of this.chunks) {
      c.shader.resources.terrainUniforms.uniforms.uTime = seconds;
    }
  }

  /** Re-packs chunks affected by terrain changes since the last call. */
  sync(): void {
    const d = this.terrain.takeDirty();
    if (d) this.repack(d);
  }

  /** Re-packs only what a change can affect (see `repackChange`), chunk by chunk. */
  private repack(r: Rect): void {
    for (const c of this.chunks) {
      if (repackChange(this.terrain, r, c.x - APRON, c.y - APRON, c.w + APRON * 2, c.h + APRON * 2, c.data)) c.source.update();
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
