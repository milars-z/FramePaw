"""Compare foreground fidelity against the reference. No ground truth is inferred."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageSequence

ROOT = Path(__file__).resolve().parents[1] / ".cache" / "opt54"


def read(folder, index):
    path = ROOT / folder / str(index)
    info = json.loads(path.with_suffix(".json").read_text())
    raw = np.unpackbits(np.fromfile(path.with_suffix(".bits"), dtype=np.uint8),
                        bitorder="little").reshape(-1, 384, 384).astype(bool)
    with Image.open(path.with_suffix(".gif")) as image:
        frames = [frame.convert("RGBA") for frame in ImageSequence.Iterator(image)]
    gif = np.stack([np.asarray(frame)[:, :, 3] > 127 for frame in frames])
    assert len(gif) == len(raw) == len(info["times"])
    return raw, gif, info, [frame.info["duration"] for frame in frames]


def overlap(a, b):
    return (a & b).sum((1, 2)) / np.maximum(1, (a | b).sum((1, 2)))


def compare(folder, index):
    raw, gif, info, duration = read(folder, index)
    base, ref, _, target = read("cpu4-fp32", index)
    assert duration == target and len(raw) == len(base)
    match = overlap(raw, base)
    area = gif.sum((1, 2))
    assert area.min() > 0 and raw.sum((1, 2)).min() > 0
    jumps = np.abs(np.diff(area)) / np.maximum(1, area[:-1])
    return dict(clip=index, ms=info["ms"], warmMs=float(np.median(info["times"][2:])),
                mean=round(float(match.mean()), 5), worst=round(float(match.min()), 5),
                worstFrame=int(match.argmin()+1), gif=round(float(overlap(gif, ref).mean()), 5),
                temporal=round(float(overlap(gif[1:], gif[:-1]).mean()), 5),
                jump=round(float(jumps.max()*100), 2), over20=int(sum(jumps > .20)))


if __name__ == "__main__":
    for folder in sys.argv[1:]:
        rows = []
        for i in (3, 1, 5, 2, 4):
            if not (ROOT / folder / f"{i}.json").exists():
                continue
            row = compare(folder, i)
            if folder.endswith("-int8-final"):
                ref = compare("cpu4-fp32", i)
                assert row['mean'] >= 0.99 and row['worst'] >= 0.96, row
                assert row['jump'] <= ref['jump'] + 1 and row['over20'] <= ref['over20'], row
            rows.append(row)
            print(folder, *row.values())
        assert len(rows) == 5, "Run the complete set"
        (ROOT / folder / "quality.json").write_text(json.dumps(rows, indent=2))
