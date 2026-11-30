"""Assemble the approved generated poses for the CodexHost maid renderer.

This is a custom 4 x 3 (legacy) or 4 x 7 scene sheet, not a Codex v2 market atlas. No poses
are drawn or synthesized here; the script only extracts, keys and registers
the selected generation outputs. Reaction sheets preserve the original legacy rows. Requires Pillow and NumPy.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / ".work" / "maid-pet"
CELL = (384, 416)
KEY = np.array([248, 5, 251], dtype=np.float32)
REACTIONS = {
    "cry": [(0, 240), (1, 320), (2, 400), (3, 280), (4, 280), (3, 280),
            (4, 280), (2, 400), (5, 400), (6, 520), (7, 600)],
    "celebrate": [(0, 220), (1, 300), (2, 180), (3, 140), (2, 180), (3, 140),
                  (4, 320), (5, 360), (6, 560), (7, 600)],
}


def interior_colors(rgb, foreground, radius=3):
    """Extend the nearest clean interior RGB into a narrow boundary band."""
    mask = Image.fromarray(foreground.astype(np.uint8) * 255)
    known = np.asarray(mask.filter(ImageFilter.MinFilter(2 * radius + 1))) > 0
    filled = rgb.copy()
    for _ in range(radius * 2 + 1):
        previous = known.copy()
        for dy, dx in [(0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)]:
            neighbors = np.roll(previous, (dy, dx), (0, 1))
            if dy > 0:
                neighbors[:dy] = False
            elif dy < 0:
                neighbors[dy:] = False
            if dx > 0:
                neighbors[:, :dx] = False
            elif dx < 0:
                neighbors[:, dx:] = False
            take = foreground & ~known & neighbors
            shifted = np.roll(filled, (dy, dx), (0, 1))
            filled[take] = shifted[take]
            known[take] = True
    return filled, known


def extract(image, chroma=False):
    pixels = np.array(image.convert("RGBA"))
    rgb = pixels[:, :, :3].astype(np.float32)
    alpha = pixels[:, :, 3].astype(np.float32)
    if chroma:
        r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
        background = (r > 200) & (b > 170) & (g < 135) & (np.minimum(r, b) - g > 95)
        alpha[background] = 0
        foreground = ~background
        extended, known = interior_colors(rgb, foreground)
        band = foreground & (np.asarray(Image.fromarray(foreground.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(7))) == 0) & known
        vector = extended - KEY
        matte = np.clip(np.sum((rgb - KEY) * vector, axis=2) / np.maximum(1, np.sum(vector * vector, axis=2)), 0, 1)
        # Reconstruct the edge against the nearby opaque foreground. Restrict
        # this operation to the keyed boundary so palette colors stay intact.
        alpha[band] = np.round(255 * matte[band])
        rgb[band] = extended[band]
    else:
        # The original transparent references contain faint key-colored noise.
        # Remove low-alpha noise and pure key remnants before downsampling.
        blue = (rgb[:, :, 0] < 14) & (rgb[:, :, 1] < 35) & (rgb[:, :, 2] > 230)
        cyan = (rgb[:, :, 0] < 8) & (rgb[:, :, 1] > 240) & (rgb[:, :, 2] > 240)
        alpha[(alpha < 32) | blue | cyan] = 0
        foreground = alpha > 0
        extended, known = interior_colors(rgb, foreground, 2)
        band = foreground & known & (np.asarray(Image.fromarray(foreground.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(5))) == 0)
        rgb[band] = extended[band]
    rgb[alpha == 0] = 0
    return Image.fromarray(np.dstack((np.clip(rgb, 0, 255).astype(np.uint8), alpha.astype(np.uint8))))


def grid(relative, columns=2, rows=2, chroma=True):
    with Image.open(SOURCE / relative) as image:
        if chroma and (columns, rows) == (2, 2):
            assert image.size == (1254, 1254), (relative, image.size)
        assert image.width % columns == 0 and image.height % rows == 0, (relative, image.size)
        width, height = image.width // columns, image.height // rows
        assert width > 0 and height > 0
        return [extract(image.crop((x * width, y * height, (x + 1) * width, (y + 1) * height)), chroma)
                for y in range(rows) for x in range(columns)]


def register(frames):
    boxes = [frame.getchannel("A").point(lambda value: 255 if value > 24 else 0).getbbox() for frame in frames]
    assert all(boxes), "Each animation frame must contain visible artwork"
    box = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
    scale = min(352 / (box[2] - box[0]), 388 / (box[3] - box[1]))
    size = (round(frames[0].width * scale), round(frames[0].height * scale))
    position = (round(192 - (box[0] + box[2]) * scale / 2), round(404 - box[3] * scale))
    result = []
    for frame in frames:
        registered = Image.new("RGBA", CELL)
        registered.alpha_composite(frame.resize(size, Image.Resampling.LANCZOS), position)
        # Clear invisible RGB, including resampling residue.
        array = np.array(registered)
        # A keyed generation can leave a handful of bright-magenta pixels in
        # the resampling fringe. They are background-colored, never part of
        # the navy/teal/skin palette, so remove them before the sheet QA.
        key_residue = (
            (array[:, :, 0] > 180) & (array[:, :, 2] > 180) &
            (array[:, :, 1] < 100) &
            (array[:, :, 0].astype(np.int16) - array[:, :, 1].astype(np.int16) > 90) &
            (array[:, :, 2].astype(np.int16) - array[:, :, 1].astype(np.int16) > 90)
        )
        array[key_residue, 3] = 0
        array[array[:, :, 3] == 0, :3] = 0
        result.append(Image.fromarray(array))
    return result, {"sourceBounds": box, "scale": scale, "position": position}


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--reactions", action="store_true", help="Require and include cry/image_01.png and celebrate/image_01.png (transparent 4 x 2 grids)")
parser.add_argument("--reaction-chroma", action="store_true", help="Remove a flat magenta background from the generated reaction grids")
parser.add_argument("--reaction-dir", type=Path, default=SOURCE, help="Directory containing cry/image_01.png and celebrate/image_01.png")
parser.add_argument("--legacy-sheet", type=Path, default=SOURCE / "legacy-scenes.webp", help="Original 4 x 3 sheet whose rows are retained when reactions are included")
parser.add_argument("--asset-output", type=Path, default=ROOT / "assets" / "otter-maid-scenes.webp")
parser.add_argument("--qa-output", type=Path, default=SOURCE / "qa")
arguments = parser.parse_args()
if arguments.reaction_chroma and not arguments.reactions:
    parser.error("--reaction-chroma requires --reactions")
reaction_dir = arguments.reaction_dir.resolve()
QA = arguments.qa_output.resolve()
asset = arguments.asset_output.resolve()
legacy_path = arguments.legacy_sheet.resolve()
if arguments.reactions:
    reaction_paths = [reaction_dir / "cry" / "image_01.png", reaction_dir / "celebrate" / "image_01.png"]
    source_paths = [legacy_path, *reaction_paths]
    for source_path in source_paths:
        if not source_path.is_file():
            parser.error(f"Missing generated artwork: {source_path}")
    with Image.open(legacy_path) as image:
        legacy_sheet = image.convert("RGBA")
    assert legacy_sheet.size == (CELL[0] * 4, CELL[1] * 3), (legacy_path, legacy_sheet.size)
    rows = [
        [legacy_sheet.crop((x * CELL[0], row * CELL[1], (x + 1) * CELL[0], (row + 1) * CELL[1]))
         for x in range(2 if row == 0 else 4)]
        for row in range(3)
    ]
    names = ["idle", "wave", "repair"]
    rows += [grid(source_path, 4, 2, arguments.reaction_chroma) for source_path in reaction_paths]
    names += ["cry", "celebrate"]
else:
    reaction_paths = []
    sources = ["idle/image_01.png", "idle/blink-v2/image_01.png", "wave/v3-clean/image_01.png", "work/v4-turn/image_01.png"]
    source_paths = [SOURCE / relative for relative in sources]
    for source_path in source_paths:
        if not source_path.is_file():
            parser.error(f"Missing generated artwork: {source_path}")
    idle = [extract(Image.open(source_path)) for source_path in source_paths[:2]]
    rows = [idle, grid(source_paths[2]), grid(source_paths[3])]
    names = ["idle", "wave", "repair"]
sheet_rows = sum((len(frames) + 3) // 4 for frames in rows)
sheet = Image.new("RGBA", (CELL[0] * 4, CELL[1] * sheet_rows))
report = {"format": f"codexhost-maid-scenes-v{2 if arguments.reactions else 1}", "cell": list(CELL), "sheet": list(sheet.size), "sources": {}, "rows": {}}
if arguments.reactions:
    report["reactionChromaKey"] = arguments.reaction_chroma
    sheet.paste(legacy_sheet, (0, 0))
QA.mkdir(parents=True, exist_ok=True)
asset.parent.mkdir(parents=True, exist_ok=True)
registered_rows = []
sheet_row = 0
for row_index, (name, frames) in enumerate(zip(names, rows)):
    if arguments.reactions and row_index < 3:
        registered = frames
        transform = {"preservedFrom": str(legacy_path.relative_to(ROOT).as_posix()) if legacy_path.is_relative_to(ROOT) else str(legacy_path)}
    else:
        registered, transform = register(frames)
    registered_rows.append(registered)
    report["rows"][name] = {"frames": len(frames), "startRow": sheet_row, **transform, "bounds": []}
    for index, frame in enumerate(registered):
        if not (arguments.reactions and row_index < 3):
            sheet.alpha_composite(frame, (index % 4 * CELL[0], (sheet_row + index // 4) * CELL[1]))
        frame.save(QA / f"{name}-{index}.png")
        box = frame.getbbox()
        assert box and box[0] >= 8 and box[1] >= 8 and box[2] <= 376 and box[3] <= 408, (name, index, box)
        report["rows"][name]["bounds"].append(box)
    sheet_row += (len(frames) + 3) // 4
for source_path in source_paths:
    label = source_path.relative_to(ROOT).as_posix() if source_path.is_relative_to(ROOT) else str(source_path)
    report["sources"][label] = hashlib.sha256(source_path.read_bytes()).hexdigest()
sheet.save(asset, lossless=True, method=6, exact=True)
sheet.save(QA / "scene-sheet.png")
report["sha256"] = hashlib.sha256(asset.read_bytes()).hexdigest()
pixels = np.array(sheet)
report["transparentFraction"] = float(np.mean(pixels[:, :, 3] == 0))
report["opaqueMagentaPixels"] = int(np.sum((pixels[:, :, 3] > 128) & (pixels[:, :, 0] > 220) & (pixels[:, :, 2] > 180) & (pixels[:, :, 1] < 100)))
assert report["opaqueMagentaPixels"] == 0
assert not np.any(pixels[:416, 768:, 3])

# Contact sheet at the actual default display size, on light and dark surfaces.
contact = Image.new("RGB", (1552, sheet_rows * 240), "#e9ecf2")
draw = ImageDraw.Draw(contact)
contact_row = 0
for name, frames in zip(names, registered_rows):
    group_rows = (len(frames) + 3) // 4
    for surface, background in enumerate(["#f4f5f7", "#10141e"]):
        left = surface * 784
        for row in range(group_rows):
            top = (contact_row + row) * 240
            draw.rectangle((left, top, left + 768, top + 239), fill=background)
            draw.text((left + 8, top + 6), f"{name} {row * 4}-{min(len(frames), row * 4 + 4) - 1} | {'light' if surface == 0 else 'dark'} | 192x208", fill="#687c96")
        for index, frame in enumerate(frames):
            thumbnail = frame.resize((192, 208), Image.Resampling.LANCZOS)
            contact.paste(thumbnail, (left + index % 4 * 192, (contact_row + index // 4) * 240 + 26), thumbnail)
    contact_row += group_rows
contact.save(QA / "contact-sheet.png")

motion = []
for tick in range(80):
    preview = Image.new("RGB", (192 * len(names), 240), "#10141e")
    painter = ImageDraw.Draw(preview)
    indices = [1 if tick % 50 in [46, 47] else 0, [0, 1, 2, 3, 2, 1][(tick // 3) % 6], (tick // 3) % 4]
    for name in names[3:]:
        elapsed = tick * 80
        selected = None
        for index, duration in REACTIONS[name]:
            if elapsed < duration:
                selected = index
                break
            elapsed -= duration
        indices.append(selected)
    for column, (name, frames, index) in enumerate(zip(names, registered_rows, indices)):
        painter.text((column * 192 + 12, 9), name, fill="#9db1c9")
        frame = (registered_rows[0][0] if index is None else frames[index]).resize((192, 208), Image.Resampling.LANCZOS)
        preview.paste(frame, (column * 192, 28), frame)
    motion.append(preview)
motion[0].save(QA / "motion-preview.gif", save_all=True, append_images=motion[1:], duration=80, loop=0, optimize=False, disposal=2)
report["ok"] = True
(QA / "assembly.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"asset": str(asset), "qa": str(QA / "contact-sheet.png"), "ok": report["ok"], "bytes": asset.stat().st_size}))
