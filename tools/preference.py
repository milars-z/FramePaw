"""Package the five public comparison clips locally, only from explicit test runs."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess

root = Path(__file__).resolve().parents[1] / ".cache"
dest = root / "compare51"
samples = [
    ("挤在小盘子里的猫", "A_male_cat_grooms_a_female_kitten_2021-08-25_August_25.webm",
     "ウィキ太郎 (Wiki Taro)", "zero/1.0"),
    ("Finchen 和 Lotti 玩玩具", "Finchen+Lotti_playing_01_(1)_ies.webm", "Frank Vincentz", "by-sa/3.0"),
    ("幼犬在窝边玩耍", "Puppiesplaying-tokyoarea-jan7-2020.webm", "Nesnad", "by/4.0"),
    ("猫妈妈和幼猫", "Cat_and_kittens.webm", "Catfan", "by-sa/3.0"),
    ("虎斑猫眯眼", "Catblinking-tokyo-area-2018-4-9.webm", "Nesnad", "by-sa/4.0"),
]
rows = []
for n, (title, source, author, license_id) in enumerate(samples, 1):
    folder = dest / str(n)
    folder.mkdir(parents=True, exist_ok=True)
    row = dict(n=n, title=title, source=source, author=author, license=license_id)
    before = root / "before51" / str(n) if n != 5 else root / "beforeblink" / "1"
    new = root / "after51" / str(n)
    alt = root / "alternate51" / str(n)
    runs = [("old", before, 0), ("top", new, 0), ("alt", alt, 1)]
    if n <= 3:
        runs.append(("scene", root / "scene51" / str(n), 0))
    for name, run, index in runs:
        meta = json.loads((run / "summary.json").read_text(encoding="utf8"))
        assert not meta["errors"] and meta.get("pick", 1) == index + 1
        assert meta["fps"] == 12
        if name == "old":
            clip = root / ("films" if n in (3, 4) else "newtest") / meta["input"]
            digest = hashlib.sha256(clip.read_bytes()).hexdigest()
            shutil.copyfile(clip, folder / "video.mp4")
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "5", "-i", str(clip),
                            "-frames:v", "1", str(folder / "cover.jpg")], check=True)
        if name == "top":
            ranking = meta["choices"]
        if name in ("alt", "scene"):
            assert ranking[:2] == meta["choices"][:2], (n, ranking, meta["choices"])
        assert digest == meta["hash"]
        gif = run / "top.gif"
        # Decode every frame. A size or frame count alone would miss frozen animations.
        raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(gif), "-pix_fmt", "rgba",
                                      "-fps_mode", "passthrough", "-f", "rawvideo", "-"])
        stride = 360 * 360 * 4
        frames = [raw[i:i+stride] for i in range(0, len(raw), stride)]
        assert len(frames) == int(meta["result"].split()[0]) and len(set(frames)) > 1
        blank = sum(not any(frame[3::4]) for frame in frames)
        shutil.copyfile(gif, folder / (name + ".gif"))
        shutil.copyfile(run / "summary.json", folder / (name + ".json"))
        row[name] = dict(meta["choices"][index], **meta["actual"], ms=meta["totalMs"],
                         unique=len(set(frames)), frames=len(frames), blank=blank)
        print(n, name, meta["top"], len(set(frames)), "/", len(frames), "blank", blank)
    rows.append(row)

html = Path(__file__).with_name("preference.html").read_text(encoding="utf8")
(dest / "index.html").write_text(html.replace("'SAMPLE_DATA'", json.dumps(rows, ensure_ascii=False)),
                                 encoding="utf8")
