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
    "head": (100, 60, 530, 520),
    "beanie": (650, 50, 1080, 430),
    "ear-near": (1185, 150, 1370, 340),
    "ear-far": (1450, 155, 1605, 335),
    "torso": (120, 555, 505, 1035),
    "arm-upper-near": (595, 470, 785, 728),
    "arm-lower-near": (835, 476, 1068, 806),
    "arm-upper-far": (1147, 471, 1333, 719),
    "arm-lower-far": (1390, 475, 1642, 798),
    "leg-upper-near": (593, 769, 805, 1033),
    "leg-lower-near": (856, 830, 1067, 1094),
    "leg-upper-far": (1138, 770, 1356, 1026),
    "leg-lower-far": (1397, 824, 1615, 1086),
    "tail": (1657, 835, 1902, 1004),
}
CRITTER_PROPS = {
    "pickaxe": (77, 85, 487, 526),
    "hammer": (538, 91, 777, 525),
    "umbrella-open": (821, 67, 1483, 692),
    "umbrella-closing": (1494, 67, 1904, 692),
    "plank": (97, 561, 836, 711),
    "bomb": (128, 732, 406, 1051),
    "spark": (440, 735, 800, 1080),
    "stop-badge": (848, 708, 1081, 1069),
    "harness": (1186, 596, 1521, 1067),
    "climbing-pick": (1577, 710, 1920, 1072),
}
# Faces share one box size so each expression keeps its layout.
_FACE_ROWS = (140, 600)
_FACE_COLS = (660, 1110, 1530)
CRITTER_FACES = {
    name: (x, y, x + 420, y + 420)
    for name, (x, y) in zip(
        ["neutral", "happy", "determined", "surprised", "scared", "pain"],
        [(c, r) for r in _FACE_ROWS for c in _FACE_COLS],
    )
}
CRITTER_FACES["reference-head"] = (60, 230, 660, 900)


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


def keep_main(img: np.ndarray, ratio: float = 0.1) -> np.ndarray:
    """Keeps the largest blob and any blob at least `ratio` of its size (drops bits of neighbouring pieces)."""
    img = img.copy()
    lab, n = ndimage.label(img[..., 3] > 0)
    if n > 1:
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        drop = np.isin(lab, np.nonzero(sizes < sizes.max() * ratio)[0] + 1)
        img[drop] = 0
    return img


def sheet(
    src: str, layout: dict[str, tuple[int, int, int, int]], dst_dir: str, min_blob: int, single: set[str] = frozenset()
) -> None:
    sheet_img = np.asarray(Image.open(SRC / src).convert("RGBA"))
    out_dir = OUT / dst_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for name, (x0, y0, x1, y1) in layout.items():
        piece = clean_alpha(sheet_img[y0:y1, x0:x1], min_blob=min_blob)
        if name in single:
            piece = keep_main(piece)
        ys, xs = np.nonzero(piece[..., 3])
        if len(xs) == 0:
            raise SystemExit(f"{src}: piece '{name}' is empty")
        tx0, tx1, ty0, ty1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        Image.fromarray(piece[ty0:ty1, tx0:tx1], "RGBA").save(out_dir / f"{name}.png", optimize=True)
        manifest[name] = {"w": int(tx1 - tx0), "h": int(ty1 - ty0), "sheetX": int(x0 + tx0), "sheetY": int(y0 + ty0)}
    (out_dir / "manifest.json").write_text(json.dumps({"source": src, "pieces": manifest}, indent=2) + "\n")
    print(f"  {dst_dir}/: {len(manifest)} pieces")


def main() -> None:
    (OUT / "forest").mkdir(parents=True, exist_ok=True)
    print("materials")
    material("forest-rock.png", "forest/rock.webp")
    material("forest-soil.png", "forest/soil.webp")
    print("edge strips")
    strip("forest-lip-top.png", "forest/lip-top.webp")
    strip("forest-lip-under.png", "forest/lip-under.webp")
    print("backdrops")
    backdrop("forest-bg-far.png", "forest/bg-far.webp")
    backdrop("forest-bg-mid.png", "forest/bg-mid.webp")
    print("sprite sheets")
    sheet("critter-parts.png", CRITTER_PARTS, "critter/parts", min_blob=200, single=set(CRITTER_PARTS))
    sheet("critter-faces.png", CRITTER_FACES, "critter/faces", min_blob=30)
    sheet("critter-props.png", CRITTER_PROPS, "critter/props", min_blob=120, single=set(CRITTER_PROPS) - {"spark"})


if __name__ == "__main__":
    main()
