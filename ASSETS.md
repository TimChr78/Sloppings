# Asset requests

Phase 1 (Forest vertical slice) needs the assets below. They can be made in any order, but #1–#5
unblock the most work. Drop files in `art/incoming/` (git-ignored) or attach them in chat, named
as in the **File** line, and tick them off.

## Status

| # | Asset | State |
| --- | --- | --- |
| 1 | Critter parts | ✅ replaced by the side-profile sheet delivered as R4 (2000², limbs split at elbows and knees, goggles separate); the near thigh is cut out of the torso by the pipeline |
| 2 | Critter faces | ✅ replaced by R2; the side view uses one eye (with brow) per expression; the smile is part of the head |
| 3 | Critter props | ✅ received; replaced by the spaced-out R3 sheet |
| 4 | Forest rock | ✅ received 2000², seams blended by pipeline. Optional redo: R5 |
| 5 | Forest soil | ✅ received 2000², seams blended by pipeline |
| 6 | Grass lip strip | ✅ received 2000×500 |
| 7 | Hanging roots strip | ✅ received 2000×500 |
| 8 | Forest backdrop far | ✅ received 2000×1125; blended seamless, parallax layer |
| 9 | Forest backdrop mid | ✅ received 2000×1125 with transparency; parallax layer |
| 10 | Entrance | ✅ received as one 2000×1125 sheet (closed and open side by side); chains are tiled up to the level top in-game |
| 11 | Exit portal | ✅ received as one 2000×1125 sheet (arch and vortex); the vortex spins behind the arch, masked to its opening |
| 12 | Builder plank tile | ✅ received 1024×256; tiles the builder's planks in the terrain shader |
| 13 | Forest trap | ✅ received as one 2000×1125 sheet; opens when a critter is near, snaps, chews, resets |
| 14 | Forest props | ✅ received as one 2000×1125 sheet; placed per level as `decor` (scenery only) |
| 15 | Effects sprites | ✅ received 2000×1125; particles are split into separate sprites, explosion and splash play as animations |
| 16 | Skill card portraits | ✅ received as one 2000×1000 sheet; shown in the skill cards |
| 17 | HUD kit | ✅ received as one 2000×1125 sheet; top bar, 9-slice bottom bar, cards, brass buttons, icons |
| 18 | Forest steel | ✅ received 1024², seams blended by pipeline |
| 19 | Splat | ✅ received; the dust ring and stars are used. The critter frames are off-model (other style, other animal), so the rigged critter plays the splat |
| 20 | Burning | ✅ received; flames, embers, smoke and soot are used. The sooty critter frames are off-model, so the rigged critter is tinted to soot under the flames |
| 21 | Drowning | ✅ received (unrequested); the water column, drops, bubbles and ripples are used, the critter frames are off-model |
| 22 | Forest water | ✅ received 2000×500 (opaque body, art repeats every 1000 px); one period is cut and its wrap cross-faded by the pipeline, the body made 85 % opaque in game |
| 23 | Forest fire | ✅ received 2000×1125; 4 flame frames (aligned, looping) and the coal bed. One 1000 px period cut per strip with a cross-faded wrap; patch ends fade out in game |
| 24 | Mouth-blank head & side mouths | ✅ received (`critter-head-hat-blank.png` 2000² + `critter-mouths-side.png` 2000×1125); feathered & aligned onto `head-hat`, swapped per expression |
| 25 | Digger shovel prop | ✅ received (`critter-prop-shovel.png` 1500×2000); scaled to 480 px height in the critter atlas and wired to Digger's vertical shovel-dig animation |
| 26 | Critter hand variants | ✅ received (`critter-hands.png` 1500×1000); scaled & rotated onto the near/far wrist joints for fists (Basher & tool grips) and open halt palms (Blocker, Shrug, Hoist) |
| 27 | Permanent skill gear (Climber & Floater) | ✅ received (`critter-skill-gear.png` 1500×1000); aligned onto `torso` so Climbers wear the coiled rope/chalk bag and Floaters carry the strapped umbrella until deployed |
| 28 | Front-facing Blocker (optional) | ✅ received (`critter-blocker-front.png` 2000×1000, 3 frames); boot-midpoint aligned to match rig height, counter-flipped so the chest STOP badge always reads cleanly |
| 29 | Vertical cliff trim & root buttresses | ✅ received (`forest-cliff-trim.png` 2000×1125, 6 pieces); cut edges feathered & packed into `forest/objects.png` as `decor-cliff-*`, layered over terrain and behind critters with automatic dig-out dissolve |
| 30 | Foreground silhouette framing | ✅ received (`forest-fg-framing.png` 2000×1125, 6 soft-bokeh pieces); packed into `forest/foreground.png` for a gently swaying foreground parallax layer |

Sources live in `art/source/` (git-ignored for now) and are processed by `tools/process_art.py`.
Lower resolutions than the specs below are fine for now; the pipeline accepts any size.

## Redo list

R1–R4 were delivered; R1 (front-facing head) is kept for menus, R2 and R4 are in the game. R7 (the head wearing beanie and goggles, one piece) is in the game; it replaced R4's head and R6.

These work in the game today, but each needed a workaround or falls short of its brief. Same rules as
below. Highest value first.

### R1. Critter head (replaces piece 1 of #1)

**File:** `critter-head.png`, at least 1024×1024, transparent.

**What was wrong:** the delivered head has no nose (the game cuts one out of the faces reference and
feathers it in, so it shows a soft patch of mismatched fur around it).

**Content:** the same head as delivered in #1, at the **same 3/4 angle, size and fur**, so the
delivered beanie, ears and body still fit. Unlike the first brief, keep it 3/4 view, matching what was
delivered, not side profile. Include the **muzzle, nose and cheek blush**. The eye, brow and mouth
areas are **plain fur**: no eyes, brows, eyelids, lashes or mouth line. No beanie, no ears. Send a
second copy with the neutral face from R2 on it, as an alignment reference.

### R2. Critter faces, two-eye set (replaces #2)

**File:** `critter-faces.png`, at least 2048×1536, transparent.

**What was wrong:** the head is 3/4 view, so both eyes show, but each expression came with one eye. The
game draws that one eye twice (squashed for the far side), which looks slightly off. Eye and mouth were
also drawn as one piece, so the game had to cut them apart by guesswork.

**Content:** for each of the 6 expressions in #2 (neutral, happy, determined, surprised, scared, pain),
three **separate** pieces, each with ≥ 40 px of clear space around it:

1. **Near eye** with its brow (the eye closer to the camera, larger).
2. **Far eye** with its brow (narrower, foreshortened by the 3/4 turn).
3. **Mouth.**

Lay them out as a grid: **one row per expression**, in the order above, the three pieces in columns
near eye, far eye, mouth. Same scale as R1, drawn to fit R1's head. Plus one reference image of R1's head
wearing each expression (6 small heads are fine) so I can place the pieces.

### R3. Critter props spacing (replaces #3)

**File:** `critter-props.png`, as in #3.

**What was wrong:** the open umbrella and the STOP badge touched neighbouring props, so pieces of the
neighbours were cut into them and had to be cleaned out.

**Content:** the same 10 props as #3 (redraw is fine, or re-lay out the delivered ones), with
**≥ 60 px of empty transparency around every prop** and nothing overlapping. The open umbrella needs
the most room: put it in its own corner.

### R4. Forearms with elbow joints (optional)

**File:** `critter-forearms.png`, any size where the critter would be about 1200 px tall (as in #1),
transparent.

**Why:** the delivered "forearm" pieces (7, 9 in #1) are whole arms, shoulder to paw with the elbow
drawn in, so the game uses each as one rigid arm and ignores the upper-arm pieces (6, 8). Arms can
swing at the shoulder but not bend. That's fine at game size; this is only for nicer swings.

**Content:** the near and far forearm, each **from the elbow to the fingertips only**, matching the
delivered upper arms (6, 8) in fur, scale and shading. Rounded elbow end so it can rotate under the
upper arm. ≥ 40 px apart.

Resolution of the parts is **not** an issue: the critter is ~1190 px tall in the delivered sheet and
is never drawn larger than ~400 px (4K, max zoom). If a large critter is ever needed (menus), send the
parts split over several images rather than one huge sheet.

### R6. Beanie and goggles made for the rig (replaces the beanie and goggles of R4)

**File:** `critter-headwear.png`, 2000×2000, transparent, plus `critter-headwear-worn.png` (any size).

**What was wrong:** the R4 beanie and goggles were drawn as loose objects lying at their own angle, not
as something worn. The beanie shows its dark inside, so the game had to guess where to cut it, and the
goggles are seen from above, so on the head they look stuck on.

**Look:** the same knitted ochre beanie with a pom-pom and the same brass-and-leather goggles, same
painterly style as R4. Seen **exactly from the side, facing right**, as if worn by the R4 head, at the
scale of the R4 head (the beanie about 500 px wide).

**Pieces on `critter-headwear.png`**, each separate with ≥ 60 px of clear space around it:

1. **Cuff:** only the folded-up band, seen from the side as it sits on a head: a thick curved band,
   higher at the back, sloping down to the forehead at the front. The bottom edge curves like the
   skull under it. **No inside of the hat** anywhere: the head fills the hole, so the band's bottom is
   just its knitted edge.
2. **Crown with pom-pom:** the knitted top that sticks up out of the cuff, slouching slightly
   backwards, the pom-pom at the back. Its bottom continues as plain knit **about 60 px below the
   line where the cuff would cover it**, cut off straight. That strip hides behind the cuff and lets
   the crown sway without a gap.
3. **Goggles front:** side view of the goggles pushed up onto a hat: the near lens and its brass rim
   facing right and a little forward, tipped forward as if resting on the cuff's front slope, the
   strap leaving it backwards. The far lens, if visible at all, only as a sliver behind.
4. **Goggles strap, back half:** the rest of the leather strap as it runs back along the cuff and
   round the back of the head, separate, so the game can put it behind the head.
5. **Rear ear (optional):** the R4 head's back ear, whole, as its own piece.

**`critter-headwear-worn.png`:** the R4 head wearing the pieces, cuff low across the forehead just
above the brow and covering the top ear, rear ear tip peeking out behind the cuff, goggles on the
cuff's front slope. Only used to place the pieces; the head can be repainted roughly.

### R7. Head with beanie and goggles as one piece (replaces R4's head and R6)

**File:** `critter-head-hat.png`, 2000×2000, transparent.

**Why:** a head, cuff, crown, goggles and strap put together from separate pieces never quite sit
right. One painting of the head wearing them does, and the rig turns it as one piece.

**Content:** the R4 head, **at the same size and in the same spot as on `critter-parts.png`** (so the
neck still fits the torso), wearing the knitted ochre beanie with the pom-pom and the brass goggles,
painted as one picture:

- **Side profile facing right**, as in the in-game reference (`art/reference/critter-side.png`).
- **Beanie:** worn low, the cuff across the forehead just above the brow, covering the top ear;
  the crown slouches slightly back with the pom-pom at the back.
- **Goggles:** pushed up and resting on the cuff's front slope, the strap running back around
  the cuff and disappearing behind the head.
- **Rear ear:** only its rounded top peeking out behind the cuff.
- **Eye area left as plain fur:** no eye, eyelids or brow. The game draws the eye (with its brow)
  from R2 for each expression, so it must not be painted in. Nose, muzzle and the smile stay
  painted, as on R4.
- Nothing below the jaw: the neck fur ends where R4's head ends.



**File:** `forest-rock.png`, 2048×2048 or larger (delivered: 2000×2000). It is fine as is; a larger
version reduces visible repeats on 4K screens.

## Rules for every asset

- **PNG**, 8-bit RGBA. No text, labels, borders, grids, watermarks or UI frames in the image.
- **Side view, orthographic.** Camera level with the subject, no perspective tilt and no top-down angle.
  Things must line up when placed side by side.
- **Style:** painterly 2D, as in the in-game mockups: soft brush texture, warm forest light, gentle
  outlines. Not photo-real, not a 3D-render look.
- **Lighting:** soft key light from the **top-left**. No cast shadow baked onto a background or floor.
  The game adds shadows.
- **Transparent** means a real alpha channel with clean edges (no white or grey halo). If the generator
  can't do alpha, use a flat pure magenta `#FF00FF` background with nothing magenta in the subject, and
  I key it out.
- **Seamless** means the left edge continues into the right edge (and top into bottom where stated).
  If it's close but not perfect, send it anyway: the pipeline fixes small seams.
- **Resolution:** sizes below are minimums. Bigger is fine if the aspect ratio matches.
- **Consistency:** everything for the critter (#1–#3, #16) must match the character sheet's proportions
  and palette: fur tan `#E8C9A0` / `#C99A6B`, vest coral `#E8664A`, beanie ochre `#E0A03A`,
  leather `#6B3E22`, brass `#C9A04A`.

---

## 1. Critter parts sheet

**File:** `critter-parts.png`, at least 2048×2048. **Why:** the critter is animated as a 2D cut-out
puppet, so every moving part must be separate.

**Content:** the Critter Explorer facing **right**, in true side profile, neutral standing pose, arms
hanging relaxed. It is drawn **disassembled**: each part is a separate piece with clear transparent space
around it (≥ 40 px), not touching or overlapping any other piece. Assembled, the critter would stand
about **1200 px tall** from boot sole to beanie top.

Parts (14):

1. **Head:** the fur head with muzzle, nose, cheek blush and fur tufts. **Face blank:** no eyes,
   brows or mouth (they come from #2). No beanie, no ears.
2. **Beanie with goggles:** knit beanie with the brass goggles on the strap, as worn, opening facing down.
3. **Near ear:** the ear closer to the camera, round, with inner pink.
4. **Far ear:** the ear behind, slightly darker (in shade).
5. **Torso:** fur body with the coral vest, pockets and leather belt with brass buckle. No arms or legs.
6. **Near upper arm:** shoulder to elbow, fur.
7. **Near forearm + hand:** elbow to fingertips, hand relaxed, palm facing the body.
8. **Far upper arm:** as 6, slightly darker.
9. **Far forearm + hand:** as 7, slightly darker.
10. **Near thigh:** hip to knee.
11. **Near shin + boot:** knee to sole, brown leather boot.
12. **Far thigh:** as 10, slightly darker.
13. **Far shin + boot:** as 11, slightly darker.
14. **Tail:** fluffy tail.

**Overlap rule:** each part extends a little past its joint (a rounded end, about 10% of its length) so
it can rotate without gaps. The torso's shoulder and hip areas are full and rounded so limbs can pivot
on top of them.

**Avoid:** cast shadows, motion lines, a floor, poses other than neutral.

## 2. Critter faces

**File:** `critter-faces.png`, at least 2048×1024.

**Content:** 6 face variants for the head in #1 (same side-profile angle and scale), drawn as **features
only** on transparency: eye, brow and mouth. A side profile shows one eye. Laid out in a row, evenly
spaced, each at the exact position it sits on the head:

1. **Neutral:** calm, small smile.
2. **Happy:** eye closed in a smile arc, open grin.
3. **Determined:** brow down, focused eye, mouth set (used when digging and bashing).
4. **Surprised:** wide eye, raised brow, small "o" mouth.
5. **Scared:** wide eye, worried brow, mouth open (bomb countdown, falling).
6. **Pain:** eye squeezed shut, mouth wavy (splat, burn).

Also send one **reference image** of the head from #1 with the neutral face on it, so I can align them.

## 3. Critter props

**File:** `critter-props.png`, at least 2048×2048. Each prop separate on transparency, drawn at the same
scale as #1, side view, oriented as held by a right-facing critter:

1. **Pickaxe:** wooden handle, iron head (digger and miner).
2. **Hammer:** small mallet, wooden handle (builder).
3. **Umbrella open:** cream and coral panels as on the character sheet, seen from the side while floating.
4. **Umbrella closing:** half-collapsed (the moment it opens or closes).
5. **Plank:** one wooden plank, 4× as long as it is thick (carried by the builder).
6. **Bomb:** round black bomb with a short fuse, no spark.
7. **Fuse spark:** small bright spark burst, separate (I animate it).
8. **STOP badge:** round badge worn on the vest by blockers.
9. **Climbing harness:** straps and a rope coil, made to sit over the torso from #1.
10. **Climbing pick:** small hand pick (optional; for the climber's hand).

## 4. Forest rock material

**File:** `forest-rock.png`, 2048×2048, **seamless in both directions**, no alpha.

**Content:** the grey mossy stone of the mockups' cliffs as a flat, front-on wall of fitted boulders and
rock faces, filling the whole square. Small moss patches in cracks, no large grass areas. Even soft
lighting with no dominant direction, no vignette, no sky, no ground line, no edges. Medium contrast so
critters stay readable on top of it.

## 5. Forest soil (cut) material

**File:** `forest-soil.png`, 2048×2048, **seamless in both directions**, no alpha.

**Content:** the inside of the earth as seen in a dug cross-section, like the dug hole in mockup 1: rich
brown soil with small pebbles, thin roots and a few tiny stones. Slightly darker and warmer than #4.
Even lighting, no edges, no surface grass.

## 6. Grass and moss lip strip

**File:** `forest-lip-top.png`, 2048×512, **seamless left to right**, transparent.

**Content:** the grass, moss and small ferns that grow on top of every ledge. The **bottom ~40%** is a
mossy band (it overlaps the ledge's top edge); above it, grass blades and small plants grow up into
transparency. Height varies along the strip so repeats aren't obvious. Lit from the top-left.

## 7. Hanging roots strip

**File:** `forest-lip-under.png`, 2048×512, **seamless left to right**, transparent.

**Content:** what hangs from the **underside** of an overhang: a thin band of dark earth and moss along
the **top edge**, with roots, vines and moss strands dangling down into transparency at varied lengths.
Darker than #6 (it's in shade).

## 8. Forest backdrop: far layer

**File:** `forest-bg-far.png`, 3840×2160, no alpha. **Seamless left to right** if possible.

**Content:** a misty deep-forest distance: pale tree silhouettes fading into fog, soft god-rays from
the upper left, a green-teal atmosphere as in the mockups. **No platforms, rocks, bridges, ledges,
characters or props in the foreground or mid-ground**: gameplay terrain is drawn over this. Low
contrast and slightly desaturated, so the play layer stands out.

## 9. Forest backdrop: mid layer

**File:** `forest-bg-mid.png`, 3840×2160, transparent. **Seamless left to right.**

**Content:** large tree trunks, roots and canopy, closer and more defined than #8, with **transparent
gaps** between the trunks and below the canopy so #8 shows through. Trunks run off the bottom of the
image (the ground is covered by gameplay terrain). Still slightly hazy compared with the play layer.

## 10. Entrance

**File:** `forest-entrance-closed.png` and `forest-entrance-open.png`, each about 768×768, transparent.

**Content:** where critters arrive at the start of a level, hanging or set high in the scene. Suggestion:
a **hollow-log hatch** or a **wicker basket on ropes** with a trapdoor bottom. Two images from the same
camera position: closed, and fully open (the trapdoor swung down). Critters drop out of the centre of the
bottom opening, about 80 px wide at this size. Match the forest's wood, rope and moss look.

## 11. Exit portal

**Files:** `forest-exit-arch.png` (about 1024×1024) and `portal-vortex.png` (1024×1024), transparent.

1. **Arch:** the mossy carved-stone arch with small stone lanterns on both sides, as in the mockups.
   The **opening is fully transparent**, so the vortex shows through. The floor of the arch is level with
   the image's bottom edge.
2. **Vortex:** the swirling blue portal on its own, centred and **circular**, so it can spin without
   showing a frame. Bright core fading to transparent at the edge.

## 12. Builder plank tile

**File:** `plank.png`, 256×64, transparent.

**Content:** one weathered wooden plank seen side-on, a little rounded at the ends, with small nail
heads. It matches the plank in #3. Planks are stacked into stairs in-game, so **no shadow and no
perspective**.

## 13. Forest trap

**File:** `forest-trap-0.png` … `forest-trap-3.png`, each about 512×512, transparent, same framing.

**Content:** a hazard that catches one critter at a time and then resets. Suggestion: a **giant
carnivorous plant** rooted in the ground. Frames:

0. Idle: closed bud, swaying.
1. Open: jaws wide, lunging.
2. Snap: jaws shut on (nothing visible: I'll hide the critter).
3. Settling: chewing, closing back to idle.

Its base sits on the bottom edge of the image.

## 14. Forest props

**File:** one image per prop, transparent, named as listed. Side view, base on the bottom edge.

| File | Content | Size |
| --- | --- | --- |
| `bridge-segment.png` | rope-bridge planks and ropes, **seamless left to right** | 512×256 |
| `bridge-post.png` | wooden post with rope lashing | 128×384 |
| `steps-small.png`, `steps-medium.png`, `steps-large.png` | mossy stone stairs, rising left to right | 256, 512, 768 wide |
| `log-hollow.png` | fallen hollow log, moss-covered | 1024×512 |
| `swing-platform.png` | wooden platform hanging on two chains, chains cut at the top | 512×768 |
| `crystal-1.png` … `crystal-3.png` | glowing green crystal clusters, different shapes | 384×384 |
| `fern-1.png` … `fern-3.png` | ferns, different sizes | 384×384 |
| `lantern-stone.png` | stone lantern with a warm light inside | 256×384 |
| `mushrooms.png` | small glowing mushroom cluster | 256×256 |

## 15. Effects sprites

**File:** one sheet, `fx.png`, at least 2048×2048, transparent, each sprite separate with space around it.

- **Dirt clods** ×4: small earth chunks.
- **Rock chips** ×3: small grey stone shards.
- **Dust puff** ×1: soft round dust cloud.
- **Leaves** ×3: single falling leaves.
- **Firefly glow** ×1: soft yellow-green glow dot.
- **Sparkle** ×1: four-point star glint.
- **Explosion** ×6 frames in a row: flash, fireball, smoke, dissipating. Cartoon style as on the poses sheet.
- **Water splash** ×4 frames in a row.

## 16. Skill card portraits

**File:** `skill-climber.png` … `skill-digger.png` (8 files), each 512×512.

**Content:** the critter performing each skill, framed like the cards in mockup 2: waist-up or full body,
same zoom and background for all 8. Background: a soft parchment/cream vignette (opaque). Skills:
climber (on a rock face), floater (with umbrella), bomber (holding the bomb), blocker (arms out, STOP
badge), builder (hammer and planks), basher (punching a rock), miner (pickaxe swinging down diagonally),
digger (pickaxe digging straight down).

## 17. HUD kit

**Files:** separate transparent PNGs, at 2× size (for HiDPI). Style: slim wood-and-brass trim on dark
glass, between the two HUD mockups.

- `panel-top.png`: top bar background, 9-slice friendly (fixed corners, stretchable middle), 1024×128.
- `panel-bottom.png`: bottom bar background, same rules, 1024×256.
- `card-frame.png`, `card-frame-active.png`: skill card frame; the active one has the cyan glow. 256×320.
- `button-round.png`, `button-round-pressed.png`: round brass button, 192×192.
- Icons, 128×128, single colour (cream `#F3E6C8`) on transparency: pause, play, fast-forward, nuke,
  restart, levels/map, close, plus, minus, clock.

## 18. Forest steel

**File:** `forest-steel.png`, 1024×1024, **seamless in both directions**, no alpha.

**Content:** the indestructible material: riveted iron plates set into the forest, weathered, with a
little moss and rust at the seams, in keeping with the brass-and-leather explorer look. It must read
at a glance as **"can't dig this"**, clearly different from rock (#4): darker, cooler, man-made
straight edges. Even lighting, no vignette, no edges. The plates should tile at a size where 3–4 plates
fit across the image.

## Rules for death sequences (#19, #20)

- **Same critter as R4:** side profile facing right, same proportions, outfit and palette, drawn at the
  same scale as `critter-parts.png` (boots to beanie top about 1890 px), or exactly half that.
- **Cartoon, not gory:** no blood, injuries or bones. Squashed, sooty, dazed and comic, like a slapstick fall.
- **One sheet per sequence, regular grid:** every frame in its own cell of the same size (for example
  1000×1000), 4 cells per row, in play order. In each cell, the **ground is the cell's bottom edge** and
  the critter's centre is the **cell's horizontal centre**, so the frames line up when played. Nothing
  crosses into a neighbouring cell.
- Particles and overlays go on the same sheet after the frames, each separate with ≥ 40 px clear space.

## 19. Splat

**File:** `critter-splat.png`, transparent, as in the rules above.

**When:** a critter lands after falling too far. Today the game just squashes the rigged critter flat,
which reads as a stretched sprite, not a fall.

**Frames (6):**

1. **Impact:** the critter hitting the ground, body squashed down and spread wide, limbs splayed,
   eyes squeezed shut, beanie popping up off the head.
2. **Pancake:** lying flat on its front, a flattened critter-shaped "pancake", the beanie landed on top.
3. **Dazed:** still flat, swirly dizzy eyes, a little wobble in the shape.
4. **Dazed, second wobble:** as 3, slightly different, so 3 and 4 can alternate.
5. **Poof:** a soft dust cloud covering the critter, the beanie still visible on top.
6. **Gone:** the cloud thinning out, only the beanie left on the ground (it fades in-game).

**Overlays:** dizzy stars ×3 (small, different shapes), an impact dust ring seen from the side
(flat and wide, about as wide as the pancake).

## 20. Burning

**File:** `critter-burn.png`, transparent, as in the rules above.

**When:** a critter touches fire or lava. Today the game only tints the critter orange, which looks
like a colour filter, not fire.

**Content:**

- **Flames, looping ×6 frames:** cartoon fire with **no critter in it**, sized to cover a standing
  critter from the boots to just above the beanie, densest at the back and top, with gaps so the critter
  shows through. It is laid over the animated critter, which keeps running in panic underneath, so frame
  6 must loop back into frame 1.
- **Sooty critter ×4 frames:** what is left when the fire goes out:
  1. Standing, covered in soot, fur frizzed out, beanie smoking, eyes blinking white in a black face.
  2. Coughing a puff of smoke.
  3. Crumbling into a pile of ash from the top down.
  4. A small ash pile with the singed beanie on top, a last wisp of smoke.
- **Particles:** embers ×3 (glowing orange specks of different sizes), smoke wisps ×3 (grey, curling
  upwards), soot flakes ×2.

## 22. Forest water

**Files:** `forest-water.png`, 2048×512, transparent.

**When:** pools and streams in the levels. A critter that walks into the water drowns (the splash,
bubbles and ripples from #21 already play). In the game a pool is a rectangle of any width,
usually 60–400 sim px wide (the critter is 24) and 30–120 deep, set in a pit in the terrain.

**Content:** two horizontal strips stacked on one sheet, **each seamless left to right**:

1. **Surface** (top 2048×128): the water's top edge seen from the side: a thin bright surface line
   with soft highlights, a little foam and a lily pad or two, fading into clear water below.
   The surface line sits about 40 px from the strip's top; above it only a faint shimmer.
2. **Body** (bottom 2048×384): the water below the surface: murky forest-green-to-teal, light at
   the top and darker towards the bottom, soft caustic light ripples, a few specks. **Semi-transparent**
   (about 60–80 % opaque) so the pit's soil shows through faintly.

The game scrolls and gently waves both, so no animation frames are needed.

## 23. Forest fire

**Files:** `forest-fire.png`, 2048×1024, transparent.

**When:** burning patches in the levels: a critter that walks into the fire burns (the flames,
embers and smoke from #20 already play). In the game a fire patch is a rectangle of any width,
usually 40–200 sim px wide and 20–40 high, standing on the ground.

**Content:** what burns in a forest: smouldering brambles or a bed of glowing embers and burning twigs.

1. **Flames, 4 frames** (each 2048×192, stacked in the top 768 px): a row of flames standing on a
   flat bottom edge, **seamless left to right**, tallest in clumps, with gaps. The 4 frames loop
   (frame 4 flows back into frame 1); the game plays them over a burning base.
2. **Base** (bottom 2048×256): the bed the flames stand on: charred twigs, glowing coals and
   ash, **seamless left to right**, flat bottom edge, about 80 px tall with clear space above.

Painted to match the flames on the burning sheet (#20) in colour and brush style.

---

## 24. Mouth-blank head & side-profile mouths (R8 — highest priority)

**Files:**
- `critter-head-hat-blank.png` — **2000×2000**, 8-bit RGBA, transparent.
- `critter-mouths-side.png` — **2000×1000** (or 2048×1024), 8-bit RGBA, transparent.

**Why:** On the current `critter-head-hat.png` (R7), the gentle smile is painted directly onto the muzzle, and the game only swaps the eye. As a result, the critter smiles serenely while burning, drowning, falling, pancaked (`splat`), or clutching a sizzling bomb (`ohno`), and looks cheerful during intense `bash`/`mine`/`dig` poses.

**Style & consistency:** Exact match to the delivered `art/source/critter-head-hat.png`: painterly 2D with soft fur brushwork, subtle warm-brown outlines, top-left key light, tan/cream fur `#E8C9A0` / `#C99A6B` / cream muzzle `#F4E4C8`, ochre beanie `#E0A03A`, brass goggles `#C9A04A`.

### Part A — `critter-head-hat-blank.png` (2000×2000)
- **Identical framing, silhouette, scale, beanie, goggles, ear, nose, cheek fur, and neck cut** to the current `art/source/critter-head-hat.png` (the painted head spans roughly `x: 377..1642, y: 122..1794` on the 2000×2000 canvas, facing **right** in side profile).
- **Both the eye area AND the mouth area left as plain uninterrupted cream muzzle fur:**
  - Keep the brown nose, muzzle bridge, subtle cheek freckles, chin contour, and lower jaw silhouette intact.
  - Remove the smile line and corner dimple completely so any mouth sprite can sit cleanly on top without a ghost smile peeking out behind it.

### Part B — `critter-mouths-side.png` (2000×1000)
- **6 separate side-profile mouths**, drawn at the **exact same scale** as `critter-head-hat-blank.png` (so each mouth is roughly **220–340 px wide** on the 2000-wide sheet, matching the muzzle of the 1265×1672 head).
- Laid out in a **3×2 grid** (3 columns × 2 rows) with **≥ 80 px of empty transparency** around every piece, facing **right** (mouth corner on the left, lips reaching toward the right muzzle profile):
  1. **Neutral** (row 1, col 1): gentle closed smile line (same warmth as the original R7 smile).
  2. **Happy** (row 1, col 2): cheerful open grin with upper lip curve, small warm pink tongue and dark mouth interior (used for `float` and `exiting`).
  3. **Determined** (row 1, col 3): tight set frown / gritted effort line, slightly downturned at the corner (used for `climb`, `block`, `build`, `bash`, `mine`, `dig`).
  4. **Surprised** (row 2, col 1): small open rounded `"o"` mouth (used for `shrug`, early `fall`, umbrella pop).
  5. **Scared** (row 2, col 2): wide open panicked yell / gasp with wavy lower lip and dark interior (used for `fall`, `ohno`, `drown`, urgent bomb countdown).
  6. **Pain** (row 2, col 3): tight grimacing / clenched teeth or wincing squiggle (used for `splat` and `burn`).
- **Important:** Paint **only the mouth line / lips / interior** on clean alpha (no fur patch behind it, no nose, no eyes). Use the same dark warm-brown line colour as the head's outlines so it blends seamlessly onto the cream muzzle fur.

---

## 25. Digger shovel prop

**File:** `critter-prop-shovel.png` — **1024×1024** (or 512×1024), 8-bit RGBA, transparent.

**Why:** The Digger skill card portrait (`art/source/skill-portraits.png`, bottom-right) shows the critter digging with an explorer's **shovel**, whereas in-game both Miner and Digger currently swing the exact same pickaxe (`props/pickaxe`). Giving the Digger a shovel makes the two digging skills immediately readable at a glance.

**Content & alignment:**
- **Orientation:** Straight **upright / vertical** (pointed metal spade blade at the **bottom**, wooden shaft running vertically up the centre, D-shaped wooden/brass grip handle at the **top**), seen from a **side / slight 3/4 view** (same orthographic angle and lighting as `props/pickaxe` and `props/hammer` on `art/source/critter-props.png`).
- **Scale:** Match `art/source/critter-props.png` proportions — on that sheet the pickaxe is `338×385` px and the hammer is `204×376` px; draw the shovel roughly **180–260 px wide × 420–480 px tall** (or centred filling ~80% of the canvas height; the pipeline scales via `art` metadata).
- **Details:** Rounded weathered steel spade blade with a slightly dirty/scuffed metallic sheen and small rivets at the socket, warm wood-grain handle (`#6B3E22`–`#9B6438`), brass ferrule ring (`#C9A04A`), sturdy D-handle at the top.
- **Avoid:** No hands on the handle, no dirt mound or cast shadow, ≥ 40 px clear transparent margin on all sides.

---

## 26. Critter hand variants (fists & open halt palms)

**File:** `critter-hands.png` — **1500×1000** (or 1536×1024), 8-bit RGBA, transparent.

**Why:** The current rig only has one relaxed half-open glove per arm (`parts/hand-near` at `197×202` px and `parts/hand-far` at `161×203` px on `critter-parts.png`). During `bash` (punching rock), `mine`/`dig`/`build` (gripping handles), and `block`/`shrug` (flat open palms), relaxed drooping fingers soften the silhouette.

**Content & layout:**
- **4 separate gloved hands** on a **2×2 grid** with **≥ 80 px of empty transparency** around each piece, matching the **exact leather glove style, brown palette (`#6B3E22` leather + lighter knuckle pad + dark cuff trim), outline weight, and ~200 px scale** of `parts/hand-near` and `parts/hand-far` on `art/source/critter-parts.png`:
  1. **Near clenched fist** (row 1, col 1): leather glove tightly curled into a sturdy fist with thumb wrapped across the front, **wrist cuff opening at top-left**, knuckles facing forward/right (matches `hand-near`'s lighter near-side lighting). Used for Basher punches and gripping tool handles.
  2. **Far clenched fist** (row 1, col 2): matching clenched fist for the far arm, slightly darker/cooler in shade (matching `hand-far`).
  3. **Near open halt palm** (row 2, col 1): fingers extended together and splayed slightly upward/forward in a clear `"STOP!"` / shrug palm gesture, wrist cuff at the bottom-left (near-side lighting).
  4. **Far open halt palm** (row 2, col 2): matching open halt palm for the far arm, slightly darker in shade.
- **Overlap rule:** Include the full rounded leather wrist cuff on every hand (extending ~25 px past the wrist joint) so rotating the hand at the wrist never opens a gap against `arm-lower-near` / `arm-lower-far`.

---

## 27. Permanent skill gear (side-profile Climber & Floater overlays)

**File:** `critter-skill-gear.png` — **1500×1000**, 8-bit RGBA, transparent.

**Why:** Climber and Floater are **permanent** skills that can be assigned long before a critter hits a wall or cliff edge. Currently, `props/harness` on `critter-props.png` is painted straight front-on and cannot sit naturally on our side-profile torso, so Climbers and Floaters look identical to plain walkers until their skill triggers.

**Content & layout:**
- **2 separate side-profile torso/backpack overlays**, drawn at the **exact scale and side-profile angle** of `parts/torso` on `art/source/critter-parts.png` (where the torso + backpack spans `640×794` px, facing **right**), laid out side by side with **≥ 100 px clear space** between them:
  1. **Climber rope & carabiner coil** (left): a neat coiled hemp climbing rope (`#D8B982` / `#A8824B`) slung diagonally across the coral vest or hooked onto the side of the canvas backpack, with a bright silver/brass carabiner clip (`#C9A04A`) and a tiny chalk pouch at the belt. Designed to layer directly over `parts/torso` without obscuring the shoulder armholes (`x: 848, y: 808` relative to the parts sheet).
  2. **Floater strapped umbrella** (right): a compact **furled cream-and-coral umbrella** (matching `props/umbrella-closing` colours `#E8664A` coral and `#F4E8CF` cream) tucked cleanly at a slight diagonal angle into the side strap of the backpack, J-handle peeking neatly above the pack. Drawn so it attaches cleanly onto the `torso` bone and hides automatically the moment the critter pops its umbrella open in `float`.
- **Optional alignment check:** Sending a quick flattened preview of `parts/torso` wearing each piece (any size) makes placement pixel-exact on the first try.

---

## 28. Front-facing Blocker (optional upgrade)

**File:** `critter-blocker-front.png` — **2000×1000** (or 2048×1024), 8-bit RGBA, transparent.

**Why:** Right now the side-profile rig holds the STOP sign out in front, which reads cleanly—but because Blockers stop walkers arriving from **both left and right**, a dedicated **front-facing** Blocker (standing squarely facing the camera with both arms stretched wide, matching the Blocker card in `art/source/skill-portraits.png`, top-right) is the classic, unmistakable silhouette.

**Content & layout:**
- **2 or 3 frames** laid out in a horizontal row, equal-sized cells (e.g. **640×960** per frame, centred horizontally, **boot soles sitting on the exact same bottom baseline** in every frame), matching the exact proportions, palette, knitted ochre beanie, brass goggles, coral vest, belt, brown leather gloves, and brown hiking boots of the assembled critter (`art/reference/critter-side.png`):
  1. **Frame 1 — Firm stance:** facing directly toward the camera, feet planted wide, determined furrowed brow and set frown, both arms extended symmetrically out to left and right with open palms facing outward (`"STOP!"` in both directions), optional small round STOP badge pinned on the chest strap.
  2. **Frame 2 — Left-lean halt:** subtle breathing bounce + slight weight shift leaning left with left palm pushing firmly out.
  3. **Frame 3 — Right-lean halt:** mirror weight shift leaning right with right palm pushing firmly out.
- **Lighting:** Same soft top-left key light and warm painterly brush outlines as `critter-parts.png` and `critter-head-hat.png`. No ground shadow baked in (the rig supplies the contact shadow).

---

## Later phases

For each later world (Dirt, Temple, Palace, Underworld, Crystal), the same set as #4–#15: surface
material, cut material, top strip, underside strip, two backdrop layers, entrance, exit arch, traps with
frames, props and effects. I'll request these when Phase 4 starts.
