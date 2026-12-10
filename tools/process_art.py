"""Turns delivered art in art/source/ into game-ready files in public/assets/.

    python3 -m venv .venv && .venv/bin/pip install -r tools/requirements.txt
    .venv/bin/python tools/process_art.py

What it does:
- Materials: removes visible seams (wrap-around cross-fade), resizes to a
  power of two, writes WebP.
- Edge strips: same, left/right only, keeping alpha.
- Sprite sheets: cuts pieces out by position, cleans faint alpha noise and
  specks, trims, writes one PNG per piece plus a JSON manifest with each
  piece's size and where it sat on the source sheet (for rigging).
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "art" / "source"
OUT = ROOT / "public" / "assets"

# Sheet layouts: piece name -> (x0, y0, x1, y1) box on the source sheet.
CRITTER_PARTS = {
    # Side-profile parts sheet (R4). Limbs are split at elbows and knees.
    "head": (130, 140, 680, 670),
    "torso": (548, 600, 1212, 1560),
    "arm-upper-near": (1260, 686, 1481, 1003),
    "arm-lower-near": (1277, 1003, 1620, 1339),
    "arm-upper-far": (1512, 675, 1721, 990),
    "arm-lower-far": (1618, 990, 1910, 1282),
    "leg-upper-far": (1037, 1198, 1310, 1510),
    "leg-lower-far": (1082, 1510, 1405, 1864),
    "leg-lower-near": (630, 1525, 919, 1942),
    "tail": (105, 1065, 673, 1559),
}
# The near thigh is drawn overlapping the torso's hip: it is cut out of the torso
# with this shape (an ellipse for its rounded top over a box for the rest).
NEAR_THIGH = {"cx": 834, "cy": 1352, "rx": 119, "ry": 130, "bottom": 1560}
# Behind the thigh the torso gets dark fur, so a swinging leg never shows a hole.
HIP_SOCKET = {"cx": 834, "cy": 1300, "rx": 112, "ry": 105, "rgb": (124, 84, 52)}
# Boots and gloves are split off the lower legs and forearms so feet and hands turn at the ankle
# and wrist. Each line runs along the top of the boot / glove cuff: the boot or glove is everything
# below it; the shin or forearm keeps everything above it, plus an overlap hidden under the cuff.
LIMB_ENDS = {
    "leg-lower-near": ("foot-near", [(620, 1632), (675, 1634), (705, 1650), (740, 1660), (780, 1652), (830, 1652), (930, 1664)]),
    "leg-lower-far": ("foot-far", [(1070, 1612), (1110, 1614), (1150, 1622), (1200, 1617), (1250, 1618), (1410, 1636)]),
    "arm-lower-near": ("hand-near", [(1277, 1350), (1395, 1225), (1510, 1115), (1620, 1009)]),
    "arm-lower-far": ("hand-far", [(1618, 1325), (1730, 1160), (1800, 1065), (1910, 917)]),
}
LIMB_END_OVERLAP = 30
# The head wearing the beanie and goggles, mouth-blank (R8) so swappable side mouths render cleanly.
HEAD_HAT = (366, 110, 1654, 1806)
# Side-profile mouths (R8): 6 expressions in one row on critter-mouths-side.png.
CRITTER_MOUTHS = {
    "neutral": (60, 400, 340, 720),
    "happy": (380, 400, 680, 720),
    "determined": (720, 400, 1000, 720),
    "surprised": (1040, 400, 1290, 720),
    "scared": (1330, 400, 1610, 720),
    "pain": (1640, 400, 1940, 720),
}
# Gloved hand variants (critter-hands.png): (box, scale, rot_ccw_deg, wrist_sheet_xy).
# Rotated and scaled to align with parts/hand-near (joint 1462,1178) and parts/hand-far (1772,1118).
CRITTER_HANDS = {
    "hand-fist-near": ((105, 85, 665, 455), 0.44, -44, (1462, 1178)),
    "hand-fist-far": ((865, 85, 1410, 460), 0.40, -55, (1772, 1118)),
    "hand-open-near": ((105, 530, 655, 955), 0.44, -44, (1462, 1178)),
    "hand-open-far": ((855, 530, 1385, 950), 0.40, -55, (1772, 1118)),
}
# Front-facing Blocker (#28): 3 frames (firm center, push left, push right) on critter-blocker-front.png.
# Each entry: (box, boot_midpoint_x_on_sheet, boot_sole_y_on_sheet).
CRITTER_BLOCKER = {
    "front-0": ((10, 60, 665, 960), 334.5, 930.0),
    "front-1": ((680, 60, 1320, 960), 987.5, 934.0),
    "front-2": ((1340, 60, 1985, 960), 1678.5, 934.0),
}
# Assembled side-profile critter height (feet to pom-pom top) in rig art px; blocker frames scale to match it.
BLOCKER_RIG_H = 1862.0
# Permanent skill gear overlays (critter-skill-gear.png) aligned to torso sheet coords (torso box starts at 548,600).
CRITTER_GEAR = {
    "climber-gear": ((240, 90, 560, 480), 1.74, (733, 726), False),
    "floater-gear": ((885, 20, 1055, 465), 1.74, (570, 592), True),
}
CRITTER_PROPS = {
    "pickaxe": (30, 90, 420, 527),
    "hammer": (482, 93, 739, 523),
    "umbrella-open": (764, 70, 1236, 544),
    "umbrella-closing": (1254, 70, 1526, 544),
    "plank": (1578, 224, 1970, 393),
    "bomb": (82, 665, 378, 1021),
    "spark": (400, 640, 820, 1060),
    "stop-badge": (846, 601, 1154, 1086),
    "harness": (1197, 615, 1576, 1071),
    "climbing-pick": (1614, 622, 1951, 1069),
}
# Faces (R2): one eye with its brow per expression; side-profile mouths come from R8 (CRITTER_MOUTHS).
CRITTER_EYES = {
    "neutral": (860, 215, 990, 395),
    "happy": (1315, 212, 1465, 375),
    "determined": (1745, 255, 1895, 392),
    "surprised": (860, 640, 990, 850),
    "scared": (1305, 650, 1450, 860),
    "pain": (1750, 690, 1925, 835),
}

# Forest objects. Both entrance states share one camera: the open half sits
# ENTRANCE_SHIFT px to the right of the closed half on the source sheet.
ENTRANCE_BOXES = {"entrance-closed": (240, 0, 900, 1000), "entrance-open": (1100, 0, 1760, 1110)}
ENTRANCE_SHIFT = 860
# Rows of the closed entrance that hold only chain; one link period, tiled upward in-game.
ENTRANCE_CHAIN = (340, 0, 800, 60)
EXIT_BOXES = {"exit-arch": (40, 150, 1120, 990), "vortex": (1150, 190, 1910, 950)}

# Trap: four frames, same framing, base on one line.
TRAP_FRAMES = [(30, 380, 500, 880), (520, 240, 990, 880), (1000, 380, 1515, 880), (1510, 380, 1970, 880)]
# Forest decorations (one per box on the props sheet).
FOREST_DECOR = {
    "bridge": (30, 90, 700, 530),
    "steps": (600, 180, 1075, 530),
    "log": (1090, 180, 1545, 500),
    "swing": (1520, 50, 1940, 700),
    "crystal": (60, 600, 480, 1065),
    "fern": (500, 580, 1090, 1065),
    "lantern": (1130, 555, 1500, 1060),
    "mushrooms": (1545, 715, 1915, 1065),
}
# Vertical cliff trim & root buttresses (forest-cliff-trim.png): name -> (box, feather_sides).
# Flat cut edges are softly feathered so each trim piece melts seamlessly into rock/soil cliffs.
FOREST_CLIFF_TRIM = {
    "cliff-corner-r1": ((90, 40, 580, 580), ("left", "top")),
    "cliff-corner-r2": ((90, 610, 570, 1080), ("left", "top", "bottom")),
    "cliff-wall-tall": ((650, 120, 1015, 1080), ("left", "top", "bottom")),
    "cliff-wall-mid": ((1110, 310, 1420, 1010), ("left", "top")),
    "cliff-corner-l": ((1410, 45, 1910, 580), ("right", "top")),
    "cliff-base": ((1330, 630, 1910, 1080), ("right", "bottom")),
}
# Foreground dark silhouette framing (forest-fg-framing.png): soft-bokeh canopy branches & ground ferns.
# Extracted by connected components in row-major order (top row L/M/R, bottom row L/M/R) so overlapping
# bounding boxes never clip or bleed into neighbouring pieces.
FOREST_FG_NAMES = [
    "fg-top-left",
    "fg-top-mid",
    "fg-top-right",
    "fg-bot-left",
    "fg-bot-mid",
    "fg-bot-right",
]

# HUD kit: name -> box. Icons are one row along the bottom.
HUD_PIECES = {
    "panel-top": (0, 0, 2000, 222),
    "panel-bottom": (15, 222, 1985, 570),
    "card": (330, 570, 600, 900),
    "card-active": (650, 555, 960, 915),
    "button": (1020, 590, 1330, 885),
    "button-pressed": (1370, 590, 1690, 885),
    "icon-ff": (1585, 930, 1780, 1090),
    "icon-nuke": (1780, 905, 1990, 1115),
}
HUD_SKILL_ICONS = ["climber", "floater", "bomber", "blocker", "builder", "basher", "miner", "digger"]
HUD_SKILL_ICON_X = [(40, 225), (230, 410), (425, 605), (615, 800), (805, 1005), (1000, 1205), (1205, 1385), (1385, 1585)]
# Skill portraits: a 4x2 grid of 474 px squares.
PORTRAITS = ["climber", "floater", "bomber", "blocker", "builder", "basher", "miner", "digger"]

# Effects sheet: loose particles are split into one sprite per blob;
# animations keep each frame whole.
FX_PARTICLES = {
    "dirt": (30, 50, 340, 360),
    "rock": (380, 50, 690, 360),
    "dust": (695, 50, 1040, 360),
    "leaf": (1050, 50, 1340, 360),
    "firefly": (1350, 50, 1660, 360),
    "sparkle": (1665, 50, 1970, 360),
}
FX_GLOWS = {"dust", "firefly", "sparkle"}
FX_FRAMES = {
    "explosion": [(40, 380, 250, 780), (250, 380, 518, 780), (518, 380, 862, 780), (862, 380, 1232, 780), (1232, 380, 1600, 780), (1600, 380, 1980, 780)],
    "splash": [(40, 790, 450, 1115), (450, 790, 950, 1115), (950, 790, 1500, 1115), (1500, 790, 1960, 1115)],
}


def seamless(img: np.ndarray, axes: tuple[int, ...], band: float = 0.18) -> np.ndarray:
    """Cross-fades each edge band with the image rolled by half, so the wrap is continuous."""
    out = img.astype(np.float32)
    for axis in axes:
        n = out.shape[axis]
        rolled = np.roll(out, n // 2, axis=axis)
        t = np.arange(n, dtype=np.float32)
        dist = np.minimum(t, n - 1 - t) / (n * band)  # 0 at the edges, 1 inside
        w = np.clip(dist, 0, 1)
        w = w * w * (3 - 2 * w)
        shape = [1] * out.ndim
        shape[axis] = n
        w = w.reshape(shape)
        out = out * w + rolled * (1 - w)
    return np.clip(out + 0.5, 0, 255).astype(np.uint8)


def edge_error(img: np.ndarray, axis: int) -> float:
    a = img[..., :3].astype(np.float32)
    first = np.take(a, 0, axis=axis)
    last = np.take(a, -1, axis=axis)
    return float(np.abs(first - last).mean())


def material(src: str, dst: str, size: int = 2048) -> None:
    img = np.asarray(Image.open(SRC / src).convert("RGB"))
    before = (edge_error(img, 0), edge_error(img, 1))
    out = seamless(img, (0, 1))
    Image.fromarray(out).resize((size, size), Image.LANCZOS).save(OUT / dst, quality=88, method=6)
    print(f"  {dst}: seam error {before[0]:.1f}/{before[1]:.1f} -> {edge_error(out, 0):.1f}/{edge_error(out, 1):.1f}")


def strip(src: str, dst: str, size: tuple[int, int] = (2048, 512)) -> None:
    img = np.asarray(Image.open(SRC / src).convert("RGBA"))
    img = clean_alpha(img, min_blob=60)
    out = seamless(img, (1,))
    Image.fromarray(out, "RGBA").resize(size, Image.LANCZOS).save(OUT / dst, quality=90, method=6)
    print(f"  {dst}: seam error {edge_error(img, 1):.1f} -> {edge_error(out, 1):.1f}")


def backdrop(src: str, dst: str) -> None:
    """Parallax layer: seamless left/right with a narrow band (wide bands ghost scenery); size kept."""
    img = np.asarray(Image.open(SRC / src).convert("RGBA"))
    opaque = bool((img[..., 3] == 255).all())
    out = seamless(img, (1,), band=0.08)
    mode = "RGB" if opaque else "RGBA"
    Image.fromarray(out[..., :3] if opaque else out, mode).save(OUT / dst, quality=88, method=6)
    print(f"  {dst}: {img.shape[1]}x{img.shape[0]} seam error {edge_error(img, 1):.1f} -> {edge_error(out, 1):.1f}")


def clean_alpha(img: np.ndarray, floor: int = 20, min_blob: int = 40) -> np.ndarray:
    """Drops near-invisible alpha and isolated specks; un-premultiplies nothing."""
    img = img.copy()
    a = img[..., 3]
    a[a < floor] = 0
    lab, n = ndimage.label(a > 0)
    if n:
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        small = np.isin(lab, np.nonzero(sizes < min_blob)[0] + 1)
        a[small] = 0
    img[a == 0, :3] = 0
    return img


def keep_main(img: np.ndarray, ratio: float = 0.4) -> np.ndarray:
    """Keeps the largest blob and any blob at least `ratio` of its size (drops bits of neighbouring pieces)."""
    img = img.copy()
    lab, n = ndimage.label(img[..., 3] > 0)
    if n > 1:
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        drop = np.isin(lab, np.nonzero(sizes < sizes.max() * ratio)[0] + 1)
        img[drop] = 0
    return img


# Critter atlas detail levels, as fractions of the original art. The game picks
# the smallest level that is still at least as detailed as the screen, so
# textures are never shrunk on the GPU by more than ~1.8x: Lanczos here keeps
# small critters much crisper than GPU mipmaps would.
ATLAS_LEVELS = (0.35, 0.2, 0.11, 0.06, 0.035)


def cut(sheet_img: np.ndarray, box: tuple[int, int, int, int], min_blob: int, single: bool) -> tuple[np.ndarray, int, int]:
    """Cleaned, trimmed piece and its top-left on the sheet."""
    x0, y0, x1, y1 = box
    piece = clean_alpha(sheet_img[y0:y1, x0:x1], min_blob=min_blob)
    if single:
        piece = keep_main(piece)
    ys, xs = np.nonzero(piece[..., 3])
    if len(xs) == 0:
        raise SystemExit(f"empty piece at {box}")
    return piece[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1], int(x0 + xs.min()), int(y0 + ys.min())


def oval(p: tuple[np.ndarray, int, int]) -> tuple[np.ndarray, int, int]:
    """Feathered oval alpha, for features cropped out of an opaque painting."""
    img, sx, sy = p
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.sqrt(((xx + 0.5 - w / 2) / (w / 2)) ** 2 + ((yy + 0.5 - h / 2) / (h / 2)) ** 2)
    a = np.clip((1.0 - r) / 0.35, 0, 1)
    img = img.copy()
    img[..., 3] = (img[..., 3] * a).astype(np.uint8)
    return img, sx, sy


def blobs(img: np.ndarray, box: tuple[int, int, int, int], min_area: int, floor: int) -> list[tuple[np.ndarray, int, int]]:
    """Every separate sprite inside a box (blobs grown a little so a leaf and its stem stay one piece)."""
    x0, y0, x1, y1 = box
    sub = clean_alpha(img[y0:y1, x0:x1], floor=floor, min_blob=30)
    grown = ndimage.binary_dilation(sub[..., 3] > 0, iterations=6)
    lab, n = ndimage.label(grown)
    out = []
    for i, sl in enumerate(ndimage.find_objects(lab), start=1):
        mask = lab[sl] == i
        piece = sub[sl].copy()
        piece[~mask] = 0
        if (piece[..., 3] > 128).sum() < min_area:
            continue
        ys, xs = np.nonzero(piece[..., 3])
        piece = piece[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        out.append((piece, x0 + sl[1].start + int(xs.min()), y0 + sl[0].start + int(ys.min())))
    return sorted(out, key=lambda p: -p[0].shape[0] * p[0].shape[1])


def feather_edges(img: np.ndarray, sides: tuple[str, ...], px: int = 18) -> np.ndarray:
    """Feathers straight cut edges of a cliff-trim sprite so it blends seamlessly onto terrain."""
    out = img.copy()
    h, w = out.shape[:2]
    a = out[..., 3].astype(np.float32)
    for side in sides:
        n = min(px, w if side in ("left", "right") else h)
        ramp = np.linspace(0.0, 1.0, n, dtype=np.float32)
        ramp = ramp * ramp * (3.0 - 2.0 * ramp)
        if side == "left":
            a[:, :n] *= ramp[None, :]
        elif side == "right":
            a[:, w - n :] *= ramp[::-1][None, :]
        elif side == "top":
            a[:n, :] *= ramp[:, None]
        elif side == "bottom":
            a[h - n :, :] *= ramp[::-1, None]
    out[..., 3] = np.clip(a + 0.5, 0, 255).astype(np.uint8)
    return out


def forest_objects() -> None:
    """Entrance, exit arch (plus a mask of its opening), portal vortex, traps, decor and cliff trim."""
    pieces: dict[str, tuple[np.ndarray, int, int]] = {}
    ent = np.asarray(Image.open(SRC / "forest-entrance.png").convert("RGBA"))
    for name, box in ENTRANCE_BOXES.items():
        img, sx, sy = cut(ent, box, 400, False)
        pieces[name] = (img, sx - (ENTRANCE_SHIFT if name == "entrance-open" else 0), sy)
    x0, y0, x1, y1 = ENTRANCE_CHAIN
    pieces["entrance-chain"] = (clean_alpha(ent[y0:y1, x0:x1], min_blob=0), x0, y0)
    ex = np.asarray(Image.open(SRC / "forest-exit.png").convert("RGBA"))
    for name, box in EXIT_BOXES.items():
        pieces[name] = cut(ex, box, 400, True)
    # The arch's opening: transparent pixels the stone fully encloses. Grown a few px so the
    # vortex tucks under the stone instead of leaving a seam.
    arch, ax, ay = pieces["exit-arch"]
    solid = arch[..., 3] > 100
    hole = ndimage.binary_fill_holes(solid) & ~solid
    lab, n = ndimage.label(hole)
    if n == 0:
        raise SystemExit("exit arch: no enclosed opening found")
    sizes = ndimage.sum(hole, lab, range(1, n + 1))
    hole = ndimage.binary_dilation(lab == int(np.argmax(sizes)) + 1, iterations=6)
    ys, xs = np.nonzero(hole)
    mask = np.zeros((*hole.shape, 4), np.uint8)
    mask[hole] = 255
    pieces["exit-opening"] = (mask[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1], ax + int(xs.min()), ay + int(ys.min()))
    trap = np.asarray(Image.open(SRC / "forest-trap.png").convert("RGBA"))
    for i, box in enumerate(TRAP_FRAMES):
        pieces[f"trap-{i}"] = cut(trap, box, 400, True)
    decor = np.asarray(Image.open(SRC / "forest-props.png").convert("RGBA"))
    for name, box in FOREST_DECOR.items():
        pieces[f"decor-{name}"] = cut(decor, box, 400, name not in ("crystal", "lantern"))
    if (SRC / "forest-cliff-trim.png").exists():
        trim = np.asarray(Image.open(SRC / "forest-cliff-trim.png").convert("RGBA"))
        for name, (box, sides) in FOREST_CLIFF_TRIM.items():
            img, sx, sy = cut(trim, box, 120, False)
            pieces[f"decor-{name}"] = (feather_edges(img, sides, px=22), sx, sy)
    pack_atlas(pieces, 0.6, OUT / "forest", "objects", width=2048)


def forest_foreground() -> None:
    """Packs soft-bokeh foreground canopy branches and bottom ferns into a separate parallax atlas."""
    if not (SRC / "forest-fg-framing.png").exists():
        return
    sheet = np.asarray(Image.open(SRC / "forest-fg-framing.png").convert("RGBA"))
    # Preserve delicate low-alpha bokeh edges (floor=4) and separate the 6 pieces by connected
    # components so neighbouring branches/ferns whose bounding boxes overlap never bleed into each other.
    a = sheet[..., 3].copy()
    a[a < 4] = 0
    lab, n = ndimage.label(a > 0)
    objs = ndimage.find_objects(lab)
    comps: list[tuple[int, int, slice, slice, int]] = []
    h_mid = sheet.shape[0] // 2
    for idx, sl in enumerate(objs, start=1):
        if sl is None:
            continue
        mask = lab[sl] == idx
        if int(mask.sum()) < 10_000:
            continue
        cy = (sl[0].start + sl[0].stop) // 2
        cx = (sl[1].start + sl[1].stop) // 2
        comps.append((0 if cy < h_mid else 1, cx, sl[0], sl[1], idx))
    comps.sort(key=lambda item: (item[0], item[1]))
    if len(comps) != len(FOREST_FG_NAMES):
        raise SystemExit(f"expected {len(FOREST_FG_NAMES)} foreground pieces, found {len(comps)}")
    pieces: dict[str, tuple[np.ndarray, int, int]] = {}
    for name, (_, _, sy, sx, idx) in zip(FOREST_FG_NAMES, comps):
        sub = sheet[sy, sx].copy()
        mask = (lab[sy, sx] == idx) & (sub[..., 3] >= 4)
        sub[~mask] = 0
        pieces[name] = (sub, int(sx.start), int(sy.start))
    pack_atlas(pieces, 0.75, OUT / "forest", "foreground", width=2048)


def plank() -> None:
    """Builder plank: the board itself, cropped tight, for the terrain shader (alpha kept for the bevels)."""
    img = np.asarray(Image.open(SRC / "plank.png").convert("RGBA"))
    ys, xs = np.nonzero(img[..., 3] > 128)
    img = img[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    Image.fromarray(img, "RGBA").resize((512, 80), Image.LANCZOS).save(OUT / "forest" / "plank.webp", quality=90, method=6)
    print(f"  forest/plank.webp from {img.shape[1]}x{img.shape[0]}")


# Forest water (#22): two strips on one sheet. The art repeats every WATER_PERIOD px; one period is
# cut out and its wrap cross-faded over WATER_BLEND px so it tiles without the sheet's edge seam.
WATER_PERIOD = 1000
WATER_BLEND = 160
WATER_SURFACE_ROWS = (0, 224)
WATER_BODY_ROWS = (250, 500)


def water() -> None:
    sheet = np.asarray(Image.open(SRC / "forest-water.png").convert("RGBA")).astype(np.float32)
    for name, (y0, y1) in (("water-surface", WATER_SURFACE_ROWS), ("water-body", WATER_BODY_ROWS)):
        strip_ = sheet[y0:y1]
        tile = strip_[:, :WATER_PERIOD].copy()
        k = np.linspace(0, 1, WATER_BLEND, dtype=np.float32)
        k = (k * k * (3 - 2 * k))[None, :, None]
        tile[:, :WATER_BLEND] = strip_[:, WATER_PERIOD : WATER_PERIOD + WATER_BLEND] * (1 - k) + tile[:, :WATER_BLEND] * k
        if name == "water-body":
            tile[..., 3] = 255
        im = Image.fromarray(np.clip(tile + 0.5, 0, 255).astype(np.uint8), "RGBA")
        im = im.resize((1024, round(im.height * 1024 / WATER_PERIOD)), Image.LANCZOS)
        im.save(OUT / "forest" / f"{name}.webp", quality=90, method=6)
        print(f"  forest/{name}.webp {im.width}x{im.height}")


# Forest fire (#23): four flame frames and a coal bed, each strip ending on a flat bottom row.
# Like the water, the art repeats every 1000 px; one period is cut with a cross-faded wrap.
FIRE_BOTTOMS = {"fire-0": 205, "fire-1": 428, "fire-2": 652, "fire-3": 875, "fire-base": 1098}
# Tall enough for the glow above the tallest flames; the top rows fade out so nothing is cut flat.
FIRE_STRIP_H = 210
FIRE_TOP_FADE = 24
FIRE_BLEND = 200


def fire() -> None:
    sheet = np.asarray(Image.open(SRC / "forest-fire.png").convert("RGBA")).astype(np.float32)
    for name, bottom in FIRE_BOTTOMS.items():
        strip_ = sheet[max(0, bottom - FIRE_STRIP_H) : bottom]
        strip_ = np.pad(strip_, ((FIRE_STRIP_H - strip_.shape[0], 0), (0, 0), (0, 0)))
        tile = strip_[:, :WATER_PERIOD].copy()
        k = np.linspace(0, 1, FIRE_BLEND, dtype=np.float32)
        k = (k * k * (3 - 2 * k))[None, :, None]
        tile[:, :FIRE_BLEND] = strip_[:, WATER_PERIOD : WATER_PERIOD + FIRE_BLEND] * (1 - k) + tile[:, :FIRE_BLEND] * k
        tile[:FIRE_TOP_FADE, :, 3] *= np.linspace(0, 1, FIRE_TOP_FADE, dtype=np.float32)[:, None]
        im = Image.fromarray(np.clip(tile + 0.5, 0, 255).astype(np.uint8), "RGBA")
        im = im.resize((1024, round(FIRE_STRIP_H * 1024 / WATER_PERIOD)), Image.LANCZOS)
        im.save(OUT / "forest" / f"{name}.webp", quality=90, method=6)
        print(f"  forest/{name}.webp {im.width}x{im.height}")


def hud() -> None:
    """HUD kit pieces and skill portraits as separate images for the HTML HUD."""
    out = OUT / "hud"
    out.mkdir(parents=True, exist_ok=True)
    kit = np.asarray(Image.open(SRC / "hud-kit.png").convert("RGBA"))
    def save(img: np.ndarray, name: str, max_h: int) -> None:
        im = Image.fromarray(img, "RGBA")
        if im.height > max_h:
            im = im.resize((round(im.width * max_h / im.height), max_h), Image.LANCZOS)
        im.save(out / f"{name}.webp", quality=90, method=6)
        print(f"  hud/{name}.webp {im.width}x{im.height}")
    for name, box in HUD_PIECES.items():
        glow = name in ("card-active", "icon-ff", "icon-nuke")
        img, _, _ = cut(kit, box, 400, not glow)
        save(img, name, 400)
    for name, (x0, x1) in zip(HUD_SKILL_ICONS, HUD_SKILL_ICON_X):
        img, _, _ = cut(kit, (x0, 895, x1, 1120), 200, True)
        save(img, f"icon-{name}", 192)
    sheet = np.asarray(Image.open(SRC / "skill-portraits.png").convert("RGBA"))
    for i, name in enumerate(PORTRAITS):
        x, y = 13 + 500 * (i % 4), 13 + 500 * (i // 4)
        img, _, _ = cut(sheet, (x - 8, y - 8, x + 482, y + 482), 400, True)
        save(img, f"portrait-{name}", 320)


# Death effects (#19 splat, #20 burn, drown). Only the effects are used; the critter itself stays
# the rigged one. Animations are listed frame by frame; loose sprites are found in a region.
DEATH_FRAMES = {
    "flame": ("death-burn.png", [(52, 86, 334, 549), (379, 106, 651, 548), (700, 58, 975, 549), (1010, 108, 1302, 548), (1346, 94, 1625, 549), (1669, 71, 1945, 548)]),
    "spout": ("death-drown.png", [(43, 183, 335, 544), (372, 197, 673, 543), (697, 140, 974, 543), (1012, 177, 1304, 540), (1331, 190, 1632, 540), (1668, 246, 1945, 543)]),
}
DEATH_SPRITES = {
    # name: (sheet, region, alpha floor)
    "star": ("death-splat.png", (1375, 270, 1575, 420), 8),
    "ring": ("death-splat.png", (1570, 295, 1985, 425), 8),
    "ember": ("death-burn.png", (1550, 600, 1930, 765), 8),
    "smoke": ("death-burn.png", (1550, 770, 1910, 990), 8),
    "soot": ("death-burn.png", (1590, 990, 1770, 1085), 20),
    "bubble": ("death-drown.png", (1560, 890, 1800, 1012), 8),
    "drop": ("death-drown.png", (1825, 890, 2000, 1005), 8),
    "ripple": ("death-drown.png", (1520, 1005, 1975, 1095), 8),
}


def fx_atlas() -> None:
    """Particle and effect-animation sprites, one sheet at full resolution."""
    sheet = np.asarray(Image.open(SRC / "fx.png").convert("RGBA"))
    pieces: dict[str, tuple[np.ndarray, int, int]] = {}
    for name, box in FX_PARTICLES.items():
        # Glows are mostly faint alpha: keep it for them, drop it (dust specks) for solid bits.
        for i, p in enumerate(blobs(sheet, box, 600, 8 if name in FX_GLOWS else 40)):
            pieces[f"{name}-{i}"] = p
    for name, boxes in FX_FRAMES.items():
        for i, box in enumerate(boxes):
            pieces[f"{name}-{i}"] = cut(sheet, box, 30, False)
    sheets: dict[str, np.ndarray] = {}
    load = lambda f: sheets.setdefault(f, np.asarray(Image.open(SRC / f).convert("RGBA")))
    for name, (f, boxes) in DEATH_FRAMES.items():
        for i, box in enumerate(boxes):
            pieces[f"{name}-{i}"] = cut(load(f), box, 30, False)
    for name, (f, box, floor) in DEATH_SPRITES.items():
        for i, p in enumerate(blobs(load(f), box, 150, floor)):
            pieces[f"{name}-{i}"] = p
    (OUT / "fx").mkdir(parents=True, exist_ok=True)
    pack_atlas(pieces, 1.0, OUT / "fx", "fx", width=2048)


def near_thigh(parts: np.ndarray) -> tuple[np.ndarray, np.ndarray, tuple[np.ndarray, int, int]]:
    """Splits the near thigh off the torso; returns the torso sheet (thigh removed, socket filled) and the thigh piece."""
    h, w = parts.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    t = NEAR_THIGH
    ell = ((xx - t["cx"]) / t["rx"]) ** 2 + ((yy - t["cy"]) / t["ry"]) ** 2 <= 1
    box = (np.abs(xx - t["cx"]) <= t["rx"]) & (yy >= t["cy"]) & (yy < t["bottom"])
    mask = ell | box
    thigh = parts.copy()
    thigh[~mask] = 0
    x0, y0 = t["cx"] - t["rx"] - 10, t["cy"] - t["ry"] - 10
    piece = cut(thigh, (x0, y0, t["cx"] + t["rx"] + 10, t["bottom"]), 400, True)
    torso = parts.copy()
    torso[mask] = 0
    sk = HIP_SOCKET
    sock = mask & (((xx - sk["cx"]) / sk["rx"]) ** 2 + ((yy - sk["cy"]) / sk["ry"]) ** 2 <= 1)
    torso[sock] = (*sk["rgb"], 255)
    return torso, mask, piece


def split_below(sheet: np.ndarray, box: tuple[int, int, int, int], line: list[tuple[int, int]], overlap: int) -> tuple[np.ndarray, np.ndarray]:
    """Splits a box of the sheet along a line y = f(x): (above, plus `overlap` px below; below)."""
    x0, y0, x1, y1 = box
    xs = np.array([p[0] for p in line], float)
    ys = np.array([p[1] for p in line], float)
    edge = np.interp(np.arange(x0, x1), xs, ys)[None, :]
    yy = np.arange(y0, y1)[:, None]
    above = sheet.copy()
    below = sheet.copy()
    above[y0:y1, x0:x1][np.broadcast_to(yy >= edge + overlap, (y1 - y0, x1 - x0))] = 0
    below[y0:y1, x0:x1][np.broadcast_to(yy < edge, (y1 - y0, x1 - x0))] = 0
    return above, below


def feather_mouth(img: np.ndarray) -> np.ndarray:
    """Feathers only the left/top cheek fur blend edge of a side-profile mouth, keeping the chin/lip outline crisp."""
    out = img.copy()
    h, w = out.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    fl = np.clip(xx / (w * 0.24), 0, 1)
    ft = np.clip(yy / (h * 0.22), 0, 1)
    feather = np.minimum(fl, ft) ** 0.7
    out[..., 3] = (out[..., 3].astype(np.float32) * feather).astype(np.uint8)
    return out


def align_hand(sheet: np.ndarray, box: tuple[int, int, int, int], scale: float, rot_ccw: float, wrist: tuple[int, int]) -> tuple[np.ndarray, int, int]:
    """Cuts a hand variant, scales and rotates it around its wrist cuff so it drops onto `wrist` in parts-sheet px."""
    piece, _, _ = cut(sheet, box, 200, True)
    h, w = piece.shape[:2]
    im = Image.fromarray(piece, "RGBA").resize((round(w * scale), round(h * scale)), Image.LANCZOS)
    arr = np.asarray(im)
    cy = np.nonzero(arr[:, max(1, int(im.width * 0.16)), 3] > 30)[0]
    cuff_x = im.width * 0.30
    cuff_y = float(cy.mean()) if len(cy) else im.height * 0.5
    pad = 420
    canvas = Image.new("RGBA", (pad * 2, pad * 2), (0, 0, 0, 0))
    canvas.paste(im, (round(pad - cuff_x), round(pad - cuff_y)))
    rot = np.asarray(canvas.rotate(rot_ccw, resample=Image.BICUBIC))
    rot = clean_alpha(rot, floor=18, min_blob=60)
    ys, xs = np.nonzero(rot[..., 3])
    trimmed = rot[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    sx = wrist[0] + int(xs.min()) - pad
    sy = wrist[1] + int(ys.min()) - pad
    return trimmed, sx, sy


def critter_atlas() -> None:
    """Packs critter parts, eyes, mouths, hands, gear and props into one sprite sheet (PixiJS JSON format)."""
    pieces: dict[str, tuple[np.ndarray, int, int]] = {}
    parts = np.asarray(Image.open(SRC / "critter-parts.png").convert("RGBA"))
    torso_sheet, _, thigh = near_thigh(parts)
    pieces["parts/leg-upper-near"] = thigh
    head_src = SRC / "critter-head-hat-blank.png"
    if not head_src.exists():
        head_src = SRC / "critter-head-hat.png"
    head_hat = np.asarray(Image.open(head_src).convert("RGBA"))
    pieces["parts/head-hat"] = cut(head_hat, HEAD_HAT, 200, True)
    for name, box in CRITTER_PARTS.items():
        if name == "head":
            continue  # replaced by the head wearing the beanie and goggles (R7/R8)
        src = torso_sheet if name == "torso" else parts
        if name in LIMB_ENDS:
            end, line = LIMB_ENDS[name]
            src, below = split_below(src, box, line, LIMB_END_OVERLAP)
            pieces[f"parts/{end}"] = cut(below, box, 200, True)
        pieces[f"parts/{name}"] = cut(src, box, 200, True)
    props = np.asarray(Image.open(SRC / "critter-props.png").convert("RGBA"))
    for name, box in CRITTER_PROPS.items():
        pieces[f"props/{name}"] = cut(props, box, 120, name != "spark")
    if (SRC / "critter-prop-shovel.png").exists():
        shovel_sheet = np.asarray(Image.open(SRC / "critter-prop-shovel.png").convert("RGBA"))
        sh, _, _ = cut(shovel_sheet, (0, 0, shovel_sheet.shape[1], shovel_sheet.shape[0]), 200, True)
        sh_h = 480
        sh_w = round(sh.shape[1] * sh_h / sh.shape[0])
        sh_im = np.asarray(Image.fromarray(sh, "RGBA").resize((sh_w, sh_h), Image.LANCZOS))
        pieces["props/shovel"] = (sh_im, 0, 0)
    if (SRC / "critter-hands.png").exists():
        hands_sheet = np.asarray(Image.open(SRC / "critter-hands.png").convert("RGBA"))
        for name, (box, sc, ang, wrist) in CRITTER_HANDS.items():
            pieces[f"parts/{name}"] = align_hand(hands_sheet, box, sc, ang, wrist)
    if (SRC / "critter-skill-gear.png").exists():
        gear_sheet = np.asarray(Image.open(SRC / "critter-skill-gear.png").convert("RGBA"))
        for name, (box, sc, (sx, sy), single) in CRITTER_GEAR.items():
            g, _, _ = cut(gear_sheet, box, 150, single)
            gh, gw = g.shape[:2]
            g_im = np.asarray(Image.fromarray(g, "RGBA").resize((round(gw * sc), round(gh * sc)), Image.LANCZOS))
            pieces[f"props/{name}"] = (g_im, sx, sy)
    faces = np.asarray(Image.open(SRC / "critter-faces.png").convert("RGBA"))
    for name, box in CRITTER_EYES.items():
        pieces[f"face/{name}-eye"] = cut(faces, box, 20, False)
    if (SRC / "critter-mouths-side.png").exists():
        mouths_sheet = np.asarray(Image.open(SRC / "critter-mouths-side.png").convert("RGBA"))
        for name, box in CRITTER_MOUTHS.items():
            m, _, _ = cut(mouths_sheet, box, 100, True)
            m = feather_mouth(m)
            sc = 1.62
            mh, mw = m.shape[:2]
            m_im = np.asarray(Image.fromarray(m, "RGBA").resize((round(mw * sc), round(mh * sc)), Image.LANCZOS))
            # Right muzzle edge sits at x=1618 and top under the nose at y=1372 on head-hat (2000x2000).
            pieces[f"face/{name}-mouth"] = (m_im, 1618 - m_im.shape[1], 1372)
    # Optional per-piece logical art size override (so native-res sprites downscale directly without intermediate upscaling).
    art_override: dict[str, tuple[int, int, int, int]] = {}
    if (SRC / "critter-blocker-front.png").exists():
        blk_sheet = np.asarray(Image.open(SRC / "critter-blocker-front.png").convert("RGBA"))
        # Scale all 3 frames by the same factor (from frame 0's 841 px tall stance -> BLOCKER_RIG_H) so height matches the rig.
        ref_h = 841.0
        k_rig = BLOCKER_RIG_H / ref_h
        for name, (box, boot_cx, boot_y) in CRITTER_BLOCKER.items():
            b, bx, by = cut(blk_sheet, box, 200, True)
            bh, bw = b.shape[:2]
            aw = round(bw * k_rig)
            ah = round(bh * k_rig)
            # Store sheetX/sheetY relative to the ground-center boot midpoint (0, 0).
            ax = round((bx - boot_cx) * k_rig)
            ay = round((by - boot_y) * k_rig)
            pieces[f"blocker/{name}"] = (b, ax, ay)
            art_override[f"blocker/{name}"] = (aw, ah, ax, ay)

    out = OUT / "critter"
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("critter*.*"):
        old.unlink()
    for level, scale in enumerate(ATLAS_LEVELS):
        pack_atlas(pieces, scale, out, f"critter-{level}", art_override=art_override)


def pack_atlas(
    pieces: dict[str, tuple[np.ndarray, int, int]],
    scale: float,
    out: Path,
    name_out: str,
    width: int = 0,
    art_override: dict[str, tuple[int, int, int, int]] | None = None,
) -> None:
    """Downscales every piece with Lanczos, then shelf-packs them tallest first with 2 px padding."""
    scaled = {}
    for name, (img, sx, sy) in pieces.items():
        if art_override and name in art_override:
            w, h, sx, sy = art_override[name]
        else:
            h, w = img.shape[:2]
        sw, sh = max(1, round(w * scale)), max(1, round(h * scale))
        scaled[name] = (Image.fromarray(img, "RGBA").resize((sw, sh), Image.LANCZOS), w, h, sx, sy)
    width = width or max(128, 1 << round(1024 * scale / 0.35 - 1).bit_length())
    pad = 2
    order = sorted(scaled, key=lambda n: -scaled[n][0].height)
    x = y = shelf = 0
    placed = {}
    for name in order:
        im = scaled[name][0]
        if x + im.width + pad > width:
            x, y, shelf = 0, y + shelf + pad, 0
        placed[name] = (x, y)
        x += im.width + pad
        shelf = max(shelf, im.height)
    height = 1 << (y + shelf).bit_length()
    atlas = Image.new("RGBA", (width, height))
    frames = {}
    for name, (px, py) in placed.items():
        im, w, h, sx, sy = scaled[name]
        atlas.paste(im, (px, py))
        frames[name] = {
            "frame": {"x": px, "y": py, "w": im.width, "h": im.height},
            "sourceSize": {"w": im.width, "h": im.height},
            "spriteSourceSize": {"x": 0, "y": 0, "w": im.width, "h": im.height},
            # Original art size and sheet position: the rig works in art px at every level.
            "art": {"w": w, "h": h, "sheetX": sx, "sheetY": sy},
        }
    atlas.save(out / f"{name_out}.png", optimize=True)
    meta = {"image": f"{name_out}.png", "size": {"w": width, "h": height}, "scale": "1", "artScale": scale, "format": "RGBA8888"}
    (out / f"{name_out}.json").write_text(json.dumps({"frames": frames, "meta": meta}, indent=1) + "\n")
    print(f"  {out.name}/{name_out}.png: {len(frames)} frames, {width}x{height} at {scale}x")


def main() -> None:
    (OUT / "forest").mkdir(parents=True, exist_ok=True)
    print("materials")
    material("forest-rock.png", "forest/rock.webp")
    material("forest-soil.png", "forest/soil.webp")
    material("forest-steel.png", "forest/steel.webp", 1024)
    plank()
    water()
    fire()
    print("edge strips")
    strip("forest-lip-top.png", "forest/lip-top.webp")
    strip("forest-lip-under.png", "forest/lip-under.webp")
    print("backdrops")
    backdrop("forest-bg-far.png", "forest/bg-far.webp")
    backdrop("forest-bg-mid.png", "forest/bg-mid.webp")
    print("critter atlas")
    critter_atlas()
    print("forest objects")
    forest_objects()
    print("forest foreground")
    forest_foreground()
    print("effects")
    fx_atlas()
    print("hud")
    hud()


if __name__ == "__main__":
    main()
