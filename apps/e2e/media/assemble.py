"""Turns the raw shots of readme.media.ts into the GIFs and the phone picture of docs/media.

Needs Pillow (pip install pillow). Run from anywhere: python apps/e2e/media/assemble.py
"""

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

E2E = Path(__file__).resolve().parent.parent
RAW = E2E / "test-results" / "media-raw"
OUT = E2E.parent.parent / "docs" / "media"
BAR, GAP, MAX_WIDTH = 34, 8, 1280
BACKGROUND = (71, 85, 105)


def compose(folder, files, labels):
    shots = [Image.open(folder / name).convert("RGB") for name in files]
    bar = BAR if any(labels) else 0
    width = sum(shot.width for shot in shots) + GAP * (len(shots) - 1)
    frame = Image.new("RGB", (width, shots[0].height + bar), BACKGROUND)
    draw = ImageDraw.Draw(frame)
    font = ImageFont.load_default(size=19)
    x = 0
    for shot, label in zip(shots, labels):
        frame.paste(shot, (x, bar))
        if label:
            draw.text((x + 14, 6), label, fill="white", font=font)
        x += shot.width + GAP
    if frame.width > MAX_WIDTH:
        height = round(frame.height * MAX_WIDTH / frame.width)
        frame = frame.resize((MAX_WIDTH, height), Image.LANCZOS)
    return frame


def gif(folder):
    film = json.loads((folder / "film.json").read_text(encoding="utf-8"))
    frames, durations = [], []
    for entry in film["frames"]:
        frame = compose(folder, entry["files"], film["labels"])
        if frames and frame.tobytes() == frames[-1].tobytes():
            durations[-1] += entry["ms"]
            continue
        frames.append(frame)
        durations.append(entry["ms"])
    # One palette for the whole film (taken from several moments), so colours do not flicker.
    picks = frames[:: max(1, len(frames) // 8)]
    sheet = Image.new("RGB", (picks[0].width, picks[0].height * len(picks)))
    for index, pick in enumerate(picks):
        sheet.paste(pick, (0, index * pick.height))
    palette = sheet.quantize(colors=200, method=Image.Quantize.MEDIANCUT)
    indexed = [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]
    target = OUT / f"{film['name']}.gif"
    indexed[0].save(
        target,
        save_all=True,
        append_images=indexed[1:],
        duration=durations,
        loop=0,
        optimize=True,
        disposal=1,
    )
    print(f"{target.name}: {len(indexed)} frames, {sum(durations) / 1000:.1f} s, "
          f"{target.stat().st_size / 1024:.0f} KiB")


def phones():
    shots = [Image.open(RAW / f"phone-{name}.png").convert("RGB") for name in ("board", "card")]
    gap = 40
    width = sum(shot.width for shot in shots) + gap * 3
    sheet = Image.new("RGB", (width, shots[0].height + gap * 2), BACKGROUND)
    x = gap
    for shot in shots:
        sheet.paste(shot, (x, gap))
        x += shot.width + gap
    sheet = sheet.resize((900, round(sheet.height * 900 / sheet.width)), Image.LANCZOS)
    sheet.save(OUT / "phone.png", optimize=True)


for film_dir in sorted(path for path in RAW.iterdir() if (path / "film.json").is_file()):
    gif(film_dir)
phones()
