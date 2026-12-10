import { BufferImageSource, Container, Geometry, Mesh, Shader, type Texture } from 'pixi.js';
import type { Rect, Terrain } from '../sim/terrain';
import { packTerrain, repackChange } from './terrain-field';

const CHUNK = 256;
/** Extra texels around each chunk so wide material blending, bevels and slope-smoothed foliage stay seamless across chunk borders. */
const APRON = 12;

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

// Fast procedural value noise for organic material seams, rocky cliffs and anti-tiling variation.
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

/**
 * Horizontally smooths the column-encoded surface distance (G = top, B = underside) across
 * neighboring valid columns so grass and hanging roots follow slopes and ellipses smoothly
 * with zero staircase stepping. Returns vec3(dist, localSlope, edgePresence).
 */
vec3 smoothSurface(vec2 w, bool isTop) {
  float bx = floor(w.x);
  float fx = fract(w.x);
  vec4 f0 = texel(vec2(bx - 1.0, w.y));
  vec4 f1 = texel(vec2(bx,       w.y));
  vec4 f2 = texel(vec2(bx + 1.0, w.y));
  vec4 f3 = texel(vec2(bx + 2.0, w.y));

  float c0 = isTop ? f0.g : f0.b;
  float c1 = isTop ? f1.g : f1.b;
  float c2 = isTop ? f2.g : f2.b;
  float c3 = isTop ? f3.g : f3.b;

  float v0 = step(0.002, c0);
  float v1 = step(0.002, c1);
  float v2 = step(0.002, c2);
  float v3 = step(0.002, c3);

  float d0 = c0 * 255.0 - 128.0;
  float d1 = c1 * 255.0 - 128.0;
  float d2 = c2 * 255.0 - 128.0;
  float d3 = c3 * 255.0 - 128.0;

  // Reject sudden vertical cliff jumps (> 6 px step between columns) so two unrelated ledges never blend.
  float centerD = v1 > 0.5 ? d1 : d2;
  v0 *= step(abs(d0 - centerD), 6.5);
  v1 *= step(abs(d1 - centerD), 6.5);
  v2 *= step(abs(d2 - centerD), 6.5);
  v3 *= step(abs(d3 - centerD), 6.5);

  // Smooth tent weights centered at bx + fx.
  float w0 = v0 * max(0.0, 1.0 - (1.0 + fx) * 0.55);
  float w1 = v1 * max(0.0, 1.0 - fx * 0.72);
  float w2 = v2 * max(0.0, 1.0 - (1.0 - fx) * 0.72);
  float w3 = v3 * max(0.0, 1.0 - (2.0 - fx) * 0.55);
  float wSum = w0 + w1 + w2 + w3;
  if (wSum < 0.001) return vec3(0.0, 0.0, 0.0);

  float d = (d0 * w0 + d1 * w1 + d2 * w2 + d3 * w3) / wSum;
  // Estimate local slope from valid left/right neighbors.
  float slope = 0.0;
  if (v0 > 0.5 && v2 > 0.5) slope = abs(d2 - d0) * 0.5;
  else if (v1 > 0.5 && v3 > 0.5) slope = abs(d3 - d1) * 0.5;
  else if (v1 > 0.5 && v2 > 0.5) slope = abs(d2 - d1);

  // Smooth fade at sharp ledge ends where neighbor columns have no surface.
  float presence = clamp((w0 + w1 + w2 + w3) / 1.45, 0.0, 1.0);
  return vec3(d, slope, presence);
}

vec3 oneWayColor(vec3 rock, float m, vec2 w) {
  // Ancient carved forest rune-stone: discrete stacked directional arrow chevrons
  // (< for ONEWAY_LEFT, > for ONEWAY_RIGHT) with an emerald-teal pulse traveling in the allowed direction.
  float allowDir = m < 5.5 ? -1.0 : 1.0;
  float ty = fract(w.y / 22.0);
  float cy = abs(ty - 0.5) * 2.0; // 0 at arrow tip, 1 at tile edge
  // Separate each row into a crisp individual arrow instead of a continuous vertical zig-zag.
  float rowMask = 1.0 - smoothstep(0.62, 0.78, cy);
  // Stagger every other row slightly so the stone reads like carved masonry.
  float rowIdx = floor(w.y / 22.0);
  float cx = fract((allowDir * w.x) / 22.0 + cy * 0.42 + mod(rowIdx, 2.0) * 0.5);
  float groove = smoothstep(0.14, 0.25, cx) * (1.0 - smoothstep(0.45, 0.56, cx)) * rowMask;
  float chev = smoothstep(0.22, 0.30, cx) * (1.0 - smoothstep(0.39, 0.47, cx)) * rowMask;
  float wave = 0.58 + 0.42 * sin(allowDir * w.x * 0.14 - uTime * 3.2);
  vec3 baseStone = rock * vec3(0.80, 0.88, 0.86);
  vec3 carved = baseStone * mix(1.0, 0.44, groove * 0.88);
  vec3 runeGlow = vec3(0.42, 0.96, 0.78) * (0.50 + 0.44 * wave);
  return mix(carved, carved * 0.55 + runeGlow, chev * 0.95);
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

  // Solid-field gradient (computed first so we know floor vs vertical cliff vs overhang).
  float rL = solidSample(vWorld + vec2(-2.2, 0.0));
  float rR = solidSample(vWorld + vec2( 2.2, 0.0));
  float rU = solidSample(vWorld + vec2( 0.0,-2.2));
  float rD = solidSample(vWorld + vec2( 0.0, 2.2));
  vec2 grad = vec2(rR - rL, rD - rU);
  float edgeMag = clamp(length(grad) * 1.15, 0.0, 1.0);
  vec2 nrm = edgeMag > 0.001 ? normalize(-grad) : vec2(0.0, -1.0);

  float raw = solidSample(vWorld);
  float microN = noise2(vWorld * 0.44);
  float cliffN = fbm2(vWorld * 0.16);
  float seamN = fbm2(vWorld * 0.09);
  float macroN = fbm2(vWorld * 0.015);
  float macroWarm = fbm2(vWorld * 0.028 + vec2(53.2, 11.9));

  // Hand-chiseled rocky edge roughness on natural cliffs/overhangs, while keeping walkable
  // top floors (nrm.y < -0.75) and man-made steel/planks strictly true to physics!
  float verticalness = 1.0 - smoothstep(0.65, 0.92, -nrm.y);
  float edgeJitter = (isSteel || isPlank)
    ? 0.0
    : ((microN - 0.5) * 0.22 + (cliffN - 0.5) * 0.30 * verticalness);
  float cov = smoothstep(0.32, 0.68, raw + edgeJitter);

  // 8-tap wide neighborhood survey (inner 3.2 px + outer 8.2 px rings, organically warped)
  // for deep geological Soil <-> Rock strata blending, steel contact shadows, dug rims & tunnel AO.
  float wSoil = 0.0;
  float wRock = 0.0;
  float wSteel = 0.0;
  float wSteelNear = 0.0;
  float wDug = 0.0;
  float wSolid = 0.0;

  vec2 warp = (vec2(seamN, noise2(vWorld * 0.09 + vec2(41.3, 19.7))) - 0.5) * 4.4;
  vec2 taps[8];
  taps[0] = vec2( 3.2,  0.0);
  taps[1] = vec2(-3.2,  0.0);
  taps[2] = vec2( 0.0,  3.2);
  taps[3] = vec2( 0.0, -3.2);
  taps[4] = vec2( 7.6,  5.6);
  taps[5] = vec2(-7.6,  5.6);
  taps[6] = vec2( 7.6, -5.6);
  taps[7] = vec2(-7.6, -5.6);

  for (int i = 0; i < 8; i++) {
    vec4 nf = texel(vWorld + taps[i] + (i >= 4 ? warp : warp * 0.35));
    float nm = matOf(nf);
    float wt = i < 4 ? 1.45 : 0.95;
    if (nm > 0.5) wSolid += wt;
    if (abs(nm - 1.0) < 0.5) wSoil += wt;
    else if (abs(nm - 2.0) < 0.5) wRock += wt;
    else if (abs(nm - 3.0) < 0.5) {
      wSteel += wt;
      if (i < 4) wSteelNear += 1.0;
    }
    if (nf.r < 0.5 && origOf(nf) > 0.5) wDug += wt;
  }
  float totalW = 4.0 * 1.45 + 4.0 * 0.95;

  // Base textures with painterly macro light/shadow variation so big cliffs never look tiled.
  vec3 rockTex = texture(uRock, vWorld / uScale.x).rgb;
  vec3 soilTex = texture(uSoil, vWorld / uScale.y).rgb;
  vec3 rockMacro = mix(vec3(0.87, 0.92, 0.86), vec3(1.10, 1.06, 0.98), macroN);
  rockMacro *= mix(vec3(0.95, 0.98, 0.94), vec3(1.05, 1.01, 0.96), macroWarm);
  rockTex *= rockMacro;
  soilTex *= mix(vec3(0.89, 0.87, 0.85), vec3(1.10, 1.06, 1.01), macroN);

  vec3 col;
  if (isSteel) {
    col = texture(uSteel, vWorld / uScale.z).rgb;
    float steelFill = wSteelNear * 0.25;
    float sL = abs(matOf(texel(vWorld + vec2(-2.0, 0.0))) - 3.0) < 0.5 ? 1.0 : 0.0;
    float sR = abs(matOf(texel(vWorld + vec2( 2.0, 0.0))) - 3.0) < 0.5 ? 1.0 : 0.0;
    float sU = abs(matOf(texel(vWorld + vec2( 0.0,-2.0))) - 3.0) < 0.5 ? 1.0 : 0.0;
    float sD = abs(matOf(texel(vWorld + vec2( 0.0, 2.0))) - 3.0) < 0.5 ? 1.0 : 0.0;
    float hi = clamp((1.0 - sL) + (1.0 - sU), 0.0, 1.0);
    float lo = clamp((1.0 - sR) + (1.0 - sD), 0.0, 1.0);
    col += vec3(0.14, 0.16, 0.18) * hi * (1.0 - steelFill * 0.5);
    col *= 1.0 - 0.34 * lo;
  } else if (isPlank) {
    vec4 pl = texture(uPlank, vWorld / uPlankP);
    col = mix(vec3(0.24, 0.15, 0.08), pl.rgb, pl.a);
    float upAir = 1.0 - solidSample(vWorld + vec2(0.0, -1.5));
    float dnAir = 1.0 - solidSample(vWorld + vec2(0.0,  1.5));
    col += vec3(0.13, 0.10, 0.05) * upAir;
    col *= 1.0 - 0.36 * dnAir;
  } else if (isOneWay) {
    col = oneWayColor(rockTex, m, vWorld);
  } else {
    // Deep geological height-blended Soil <-> Rock transition: bright boulders protrude
    // organically into the soil while rich dark earth fills the crevices between stones.
    float orgSum = wSoil + wRock;
    if (wSoil > 0.01 && wRock > 0.01) {
      float rockFrac = clamp(wRock / orgSum, 0.0, 1.0);
      float rockHeight = dot(rockTex, vec3(0.32, 0.48, 0.20));
      float blend = smoothstep(0.14, 0.86, rockFrac + (rockHeight - 0.43) * 0.82 + (seamN - 0.5) * 0.42);
      col = mix(soilTex, rockTex, blend);
      // Warm earthy crevice AO right along the interlocking boundary.
      float seamAO = 1.0 - abs(blend * 2.0 - 1.0);
      col *= 1.0 - 0.20 * seamAO;
    } else {
      col = abs(m - 2.0) < 0.5 ? rockTex : soilTex;
    }

    // Recessed contact shadow where natural earth/rock meets embedded steel plates.
    if (wSteel > 0.01) {
      float steelProx = clamp(wSteel / (totalW * 0.58), 0.0, 1.0);
      col *= mix(1.0, 0.56, steelProx * steelProx);
    }

    // Freshly dug rim: reveal darker earthy cross-section along carved tunnel borders.
    float dugRim = clamp(wDug / (totalW * 0.45), 0.0, 1.0);
    if (dugRim > 0.01) {
      vec3 cutSoil = soilTex * vec3(0.74, 0.66, 0.58);
      col = mix(col, cutSoil, dugRim * (abs(m - 2.0) < 0.5 ? 0.54 : 0.34));
    }
  }

  // 2.5D directional relief lighting from top-left forest sun.
  if (edgeMag > 0.01 && !isSteel && !isPlank) {
    float ndl = dot(nrm, normalize(vec2(-0.65, -0.76)));
    col += vec3(0.12, 0.11, 0.06) * max(0.0, ndl) * edgeMag;
    col *= 1.0 - 0.26 * max(0.0, -ndl) * edgeMag;
  }

  // Subtle dark contour rim at the terrain silhouette so foreground rock pops off the misty forest.
  col *= 1.0 - 0.30 * (1.0 - smoothstep(0.50, 0.98, raw));
  float alpha = cov;

  // Dug tunnels: shadowed back-wall earth with deep interior ambient occlusion near solid walls.
  if (origOf(f) > 0.5 && f.r < 0.5) {
    vec3 backTex = texture(uSoil, vWorld / uScale.y * 1.25 + vec2(0.37, 0.19)).rgb;
    float wallAO = clamp(wSolid / (totalW * 0.65), 0.0, 1.0);
    vec3 back = backTex * mix(vec3(0.34, 0.30, 0.28), vec3(0.17, 0.14, 0.15), wallAO);
    col = mix(back, col, cov);
    alpha = 1.0;
  }

  // Hanging roots under natural overhangs — horizontally smoothed (no stair-stepping) with gentle breeze sway.
  vec3 underS = smoothSurface(vWorld, false);
  if (underS.z > 0.01) {
    float dist = underS.x + fract(vWorld.y) - 1.0;
    float v = uLipUnderP.z + dist / uLipUnderP.y;
    if (v > 0.0 && v < 1.0) {
      float sway = max(0.0, dist) * 0.08 * sin(uTime * 1.3 + vWorld.x * 0.045);
      vec4 s = texture(uLipUnder, vec2((vWorld.x + sway) / uLipUnderP.x, clamp(v, 0.003, 0.997)));
      float slopeKeep = 1.0 - smoothstep(1.1, 2.2, underS.y);
      s *= smoothstep(1.0, 0.93, v) * slopeKeep * underS.z;
      col = mix(col, s.rgb, s.a);
      alpha = max(alpha, s.a);
    }
  }

  // Grass and moss on natural ledge tops — smoothly curved along slopes, fading cleanly off sheer cliffs!
  vec3 topS = smoothSurface(vWorld, true);
  if (topS.z > 0.01) {
    float dist = topS.x - fract(vWorld.y);
    float v = uLipTopP.z - dist / uLipTopP.y;
    if (v > 0.0 && v < 1.0) {
      float sway = max(0.0, dist) * 0.11 * sin(uTime * 1.7 + vWorld.x * 0.06);
      vec4 s = texture(uLipTop, vec2((vWorld.x + sway) / uLipTopP.x, clamp(v, 0.003, 0.997)));
      // Full grass on flat/walkable slopes; fades smoothly out on steep cliff faces so no vertical slivers appear.
      float slopeKeep = 1.0 - smoothstep(0.85, 1.75, topS.y);
      s *= smoothstep(0.0, 0.06, v) * slopeKeep * topS.z;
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
