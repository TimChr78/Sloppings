# Asset requests

Delivered one at a time, in this order. Drop files in `art/incoming/` (or attach in chat) and tick them off.

## Rules for every asset

- **PNG**, no text, labels, borders, grid or watermark in the image.
- **Side view, orthographic** (no perspective tilt), matching the painted style of the in-game mockups.
- **Light from top-left**, soft. No cast shadow baked onto a background.
- "Transparent" means a real alpha channel. If the generator can't do alpha, use a flat pure
  magenta `#FF00FF` background and I key it out.
- "Seamless" means it tiles. If it doesn't quite, send it anyway: `tools/` makes it seamless.

## Phase 1: Forest vertical slice

| # | Asset | Spec | Status |
| --- | --- | --- | --- |
| 1 | **Critter parts sheet** | Critter facing right, neutral standing pose, every part separate and not overlapping, on transparency: head (face blank: no eyes/mouth), beanie with goggles, near ear, far ear, torso with vest + belt, near upper arm, near forearm + hand, far upper arm, far forearm + hand, near thigh, near shin + boot, far thigh, far shin + boot, tail. Character ~1200 px tall if assembled. | ☐ |
| 2 | **Critter faces** | Same head angle as #1, eyes + brows + mouth only on transparency, 6 variants: neutral, happy, determined, surprised, scared, eyes-closed (pain). | ☐ |
| 3 | **Critter props** | On transparency, sized to match #1: pickaxe, hammer, umbrella open, umbrella closed, single wooden plank, round bomb with lit fuse, STOP badge, climbing harness with rope coil. | ☐ |
| 4 | **Forest rock material** | Seamless 2048×2048. Grey mossy boulder/stone face as seen in the mockups' cliffs, evenly lit, no sky, no edges. | ☐ |
| 5 | **Forest soil cut material** | Seamless 2048×2048. Brown earth cross-section with pebbles and thin roots (the inside of the dug hole in mockup 1). | ☐ |
| 6 | **Grass/moss lip strip** | 2048×512, tiles horizontally, transparency below. Grass and moss tufts that sit on top of a ledge and overhang its edge by a little. | ☐ |
| 7 | **Hanging roots strip** | 2048×512, tiles horizontally, transparency. Roots and moss dangling from the underside of an overhang. | ☐ |
| 8 | **Forest backdrop, far** | 3840×2160. Misty forest, light shafts, distant trees. No platforms, no characters, no foreground. | ☐ |
| 9 | **Forest backdrop, mid** | 3840×2160 on transparency. Big tree trunks and canopy, gaps transparent so the far layer shows through. | ☐ |
| 10 | **Entrance** | On transparency. Where critters arrive: e.g. a hollow tree stump or hanging wicker basket with a hatch, shown **closed** and **open** as two images. | ☐ |
| 11 | **Exit portal** | Two images on transparency: (a) the mossy stone arch with lanterns, centre **empty/transparent**; (b) the blue vortex alone, square, so I can spin it. | ☐ |
| 12 | **Builder plank tile** | One plank step, ~256×64, on transparency, matching the plank in #3 (I stack it into stairs). | ☐ |
| 13 | **Forest trap** | On transparency, 3–4 key frames: idle, triggered, reset. Suggest a snapping carnivorous plant. | ☐ |
| 14 | **Forest props** | Separate images on transparency: rope bridge segment (tiles horizontally), bridge post, stone steps (3 sizes), fallen hollow log, swing platform on chains, green crystal cluster (3 variants), fern (3 variants), stone lantern. | ☐ |
| 15 | **FX sprites** | On transparency: dirt clod (4 variants), dust puff, rock chip (3), leaf (3), firefly glow, sparkle, explosion (4–6 frames), water splash (4 frames). | ☐ |
| 16 | **Skill card portraits** | Only if the HUD uses portrait cards: 8 square images (climber, floater, bomber, blocker, builder, basher, miner, digger), same framing and background. | ☐ |
| 17 | **HUD kit** | Depends on the chosen HUD style: panel backgrounds and button frames as separate 9-slice-friendly images, plus icons for pause, fast-forward, nuke, restart, levels, close, plus, minus. | ☐ |

## Later phases

Per world (Dirt, Temple, Palace, Underworld, Crystal), the same set as #4–#15: rock/surface material,
cut material, top lip strip, underside strip, two backdrop layers, entrance, exit arch, traps with
frames, props, FX. Requested when Phase 4 starts.
