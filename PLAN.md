# Critter Explorer (working title): technology choice and dev plan

## IP ground rules

The genre is fair game: a crowd of walkers, skills assigned by clicking, destructible terrain, save N of M.
The following are not, and stay out of this repo:

- The "Lemmings" name and branding, in the title, store pages, code identifiers and asset names.
- Anything extracted from the Amiga disks: sprites, tiles, palettes, sounds, music.
- Original level layouts, **level names** (e.g. "Just dig!") and the difficulty tier names
  (Fun / Tricky / Taxing / Mayhem). We use our own, e.g. *Sprout / Trail / Wild / Peril*.
- The original character's look. **Resolved:** the original Critter Explorer design.

The clone in `/home/tim/LemmingsClone` informed the structure, but the simulation here is written fresh at
the new scale. The clone's basher/miner hole masks came from the original game data and were deliberately
not carried over; carving shapes here are procedural. Its `public/assets`, extractor output and disk images stay out.

## Technology choice

**TypeScript + Vite + PixiJS v8 (WebGPU, WebGL2 fallback), wrapped with Tauri (desktop/Steam) and Capacitor (iOS/Android).**

1. **Gameplay is 2D; the art is painterly 2.5D.** The in-game mockups are painted side-on scenes, so a
   2D renderer with layers, lighting and shaders matches them exactly. Full 3D would add cost for no gain.
2. **We already have a tested simulation in TS** (~3.9k lines, headless tests, Playwright smoke tests).
   Porting it is weeks faster than rewriting it in another engine.
3. **Web-first means one build for every platform**, instant playtest links, and fast agent-driven iteration.
4. **PixiJS v8** gives batched sprites, meshes, custom shaders, render textures and filters, with no engine lock-in.

Runner-up: **Godot 4**, if console ports or a designer-facing editor matter more than reusing the TS sim.

### Rendering approach

| Layer | Technique |
| --- | --- |
| Backdrop | 2–3 painted parallax layers per world, animated light shafts, drifting fireflies/dust |
| Terrain | **Material mask** (see below) is the truth, uploaded to the GPU and updated on every dig. A shader paints each material with its tiling texture and adds a soft edge band, a grass/moss lip on up-facing edges and hanging roots under overhangs, all derived from the mask. |
| Dug cuts | Pixels exposed by digging show the material's **cut texture** (e.g. rock skin outside, brown soil with roots inside, as in the mockup's dug hole), plus a darker rim. |
| Props / traps / portals | Painted sprites; animated parts (portal vortex, flames, swinging platforms) as separate layers driven by shader/tween |
| Characters | **2D cut-out skeletal rig**: the critter painted as separate parts (head, beanie, ears, torso, arms, legs, tail), animated by keyframe data. See "Character pipeline". |
| Lighting | Additive light sprites (lanterns, crystals, portal, lava) plus per-world colour grading LUT; light normal maps optional later |
| Post | Bloom on emissives, light vignette |

### Terrain material mask

One byte per sim pixel: `0` air, then material IDs per world, e.g. `soil` (diggable), `rock`
(diggable, slower dust), `steel` (indestructible: ancient stone, iron), `plank` (builder bridges),
`one-way-left/right`. A second bit-plane records "was solid at level start", which drives the cut texture.

### Modern resolution

Target: crisp at 1080p, 1440p and 4K, any aspect from phone portrait to 32:9 ultrawide, HiDPI aware.

- **Sim resolution ≠ render resolution.** Logic runs on a sim grid; the renderer draws at whatever scale
  the screen and zoom need. No pixel-art upscaling.
- **Scale, from the in-game mockups:** critter ≈ **60 px tall at 1080p** default zoom (≈ 120 px at 4K),
  ≈ 24 sim px tall. Zoom range 0.5×–2.5×. Levels typically 3000–6000 × 1000–2000 sim px, scrolling both axes.
- **Smooth dug edges:** the mask is upsampled in the shader (bilinear + threshold, soft SDF band), so
  carved holes stay smooth at 4K.
- **Texel density:** materials ≈ 4 texels per sim px; character parts painted for 300 px tall
  (max zoom at 4K), mipmapped down.
- **Resolution tiers:** KTX2/Basis textures in 1× and 2× tiers per device; dynamic resolution scaling
  for phones and integrated GPUs.
- **Camera / aspect:** frame by height, reveal more width on wider screens; clamp to level bounds; no
  letterboxing; mobile safe-area insets.
- **UI:** HTML/CSS overlay (sharp text, accessible, easy to restyle), scaled by `devicePixelRatio` and a
  user UI-scale setting. Touch targets ≥ 44 pt. HUD may use ≤ 18 % of screen height combined.
- **Perf budget:** 4K @ 60 fps on a mid-range desktop GPU; 1080p-equivalent @ 60 on a 3-year-old phone;
  150 critters plus particles.

### Character pipeline

The reference poses are painted stills; consistent frame-by-frame animation can't come from them
directly. Plan:

1. A **parts sheet** of the critter (side view, separated parts on transparency).
2. A small in-house rig format (JSON bones + keyframes), rendered as a Pixi container hierarchy
   (with mesh deformation for the vest and tail if needed). Animations authored in code / a tiny
   in-browser pose editor: walk, fall, float (umbrella), climb, block, build, bash, mine, dig,
   shrug (out of planks), bomber countdown, explode, splat, drown, burn, exit cheer.
3. Prop overlays per skill (pickaxe, hammer, umbrella, plank, bomb, STOP badge, harness), swapped per animation.
4. Face expressions (happy / determined / surprised / scared) as swappable face sprites.

Optional upgrade: Spine for hand-authored animation (pixi-spine runtime) if an animator joins.
Alternative: 3D model → Blender-baked sprites, if a 3D model becomes available.

### Character readability

The mockups show the coral vest reading well against green forest and grey rock. For warm worlds
(Dirt, Underworld): thin dark outline, cool rim light, contact shadow, hover/selected ring (the
cyan ring in mockup 2). Validated per world.

### Simulation

- Fixed tick (port the clone's), **deterministic integer math**, seeded RNG.
- Physics constants expressed relative to critter size, so scale can be tuned after the slice.
- Every level ships with a **replay solution** (tick + critter id + skill). CI replays all of them
  headless, so a physics change that breaks a level fails the build.

### Tooling

- **Level format:** JSON. Terrain from a per-world piece library (stamped into the material mask) plus
  freehand material strokes, objects, skills and release rate.
- **In-game level editor** (dev route): place/scale/flip pieces, paint materials, place
  entrance/exit/traps, test-play, record solution replay.
- **Asset pipeline:** `tools/` scripts: make textures seamless, slice/trim parts, pack atlases, encode
  KTX2, write the manifest.
- **Tests:** Vitest for sim, Playwright for UI smoke, replay suite for levels.

## Worlds

1. **Forest** (mossy rock, roots, rope bridges, green crystals). This is the vertical-slice world, since it has the richest references.
2. Dirt (underground cave)  3. Temple  4. Palace (marble)  5. Underworld (lava)  6. Crystal cave

## Dev plan

| Phase | Scope | Exit criteria |
| --- | --- | --- |
| **0. Foundation** ✅ | Repo, Vite/TS/Pixi, CI. Port sim: strip Amiga constants, material mask, configurable scale, seeded RNG, replay record/playback. | Headless sim passes ported physics tests; replay round-trips. |
| **1. Vertical slice: Forest** (≈3 wks) | Terrain shader with cut textures, parallax, placeholder critter, all skills, HUD, entrance + portal exit, one trap, 5 new levels. | A stranger plays 5 levels start to finish at 60 fps, 4K and phone. |
| **2. Character** (≈2 wks, parallel) | Parts sheet → rig → all animations, props, expressions. | Rigged critter replaces placeholder with no sim change. |
| **3. Editor** (≈2 wks) | Level editor, piece library, solution recording. | A level is built and verified without touching code. |
| **4. Worlds 2–6** (≈7 wks) | Dirt, Temple, Palace, Underworld, Crystal: materials, backdrops, pieces, hazards (water, masher, sawblade, flame jet, lava, arc zapper), ~20 levels each. | All levels pass replay CI. |
| **5. Meta + UX** (≈2 wks) | World map, save/progress, settings, touch, rewind, accessibility. | Playable on phone and desktop. |
| **6. Polish + audio** (≈3 wks) | VFX, original music + SFX, perf, localisation. | Perf budget met on target devices. |
| **7. Ship** | PWA, Tauri (Steam), Capacitor builds, store assets. | Release candidates per platform. |

Asset requests, in order: see [ASSETS.md](ASSETS.md).

## Open decisions

1. Final game title. Working title: Critter Explorer.
2. HUD style: slim dark glass (mockup 1) vs wood & brass (mockup 2) vs hybrid (recommended: mockup 1's slim
   footprint with mockup 2's portrait skill cards, saved-progress bar and a lighter wood/brass skin).
3. Platform priority: web/desktop first (recommended) or mobile first.
4. Character pipeline: 2D cut-out rig (recommended) vs 3D model baked to sprites.
