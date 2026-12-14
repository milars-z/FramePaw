"""Pack the five authorized 5.1 clips + matched 5.2 outputs for offline inspection."""
import json
import shutil
import sys
from pathlib import Path
from hashlib import sha256

import numpy as np
from PIL import Image, ImageSequence

root = Path(__file__).resolve().parents[1] / ".cache"
speed = "--speed" in sys.argv
browser = "--cutie-web" in sys.argv
dest = root / ("masks54" if speed else "masks53" if browser else "masks52")
samples = [
    ("猫咪挤成一团", "A_male_cat_grooms_a_female_kitten_2021-08-25_August_25.webm",
     "ウィキ太郎 (Wiki Taro)", "zero/1.0", "留意下方的猫和右上角的柜门。旧版会吞掉小猫，随后带入背景。"),
    ("玩具轨道两端的猫", "Finchen+Lotti_playing_01_(1)_ies.webm", "Frank Vincentz", "by-sa/3.0",
     "观察右侧翻身的猫。透明贴纸未保留轨道，动作上下文仍有损失。"),
    ("幼犬和窝垫", "Puppiesplaying-tokyoarea-jan7-2020.webm", "Nesnad", "by/4.0",
     "留意浅色幼犬和窝垫的交界。比较第 8、9 帧，旧版突然把窝垫一起抠进来。"),
    ("仰头靠近镜头", "Cat_and_kittens.webm", "Catfan", "by-sa/3.0",
     "猫在靠近镜头，面积应当逐渐变大。人脚与猫的误分仍会干扰，发布前请检查。"),
    ("虎斑猫眯眼", "Catblinking-tokyo-area-2018-4-9.webm", "Nesnad", "by-sa/4.0",
     "原版已较平稳。下方另有稳定特写，可对比眼周变化和峰值停顿。"),
]


def inspect(path, out):
    with Image.open(path) as image:
        durations, frames = [], []
        for f in ImageSequence.Iterator(image):
            durations.append(f.info["duration"])
            frames.append(f.convert("RGBA"))
    masks = np.stack([np.asarray(f)[:, :, 3] > 127 for f in frames])
    counts = masks.sum((1, 2))
    changes = abs(np.diff(counts)) / np.maximum(counts[:-1], 1)
    iou = (masks[1:] & masks[:-1]).sum((1, 2)) / (masks[1:] | masks[:-1]).sum((1, 2))
    assert min(counts) > 0 and len({f.tobytes() for f in frames}) > 1
    sheet = Image.new("RGBA", (216 * len(frames), 216))
    for i, frame in enumerate(frames):
        sheet.paste(frame.resize((216, 216), Image.Resampling.LANCZOS), (i * 216, 0))
    sheet.save(out)
    return dict(n=len(frames), jump=round(float(changes.max())*100, 1),
                bad=int(sum(changes > .2)), iou=round(float(iou.mean()), 3),
                peak=int(changes.argmax())+2, pixels=counts.tolist(), ms=durations)


rows = []
for index, n in enumerate([3, 1, 5] if browser else [3, 1, 5, 2, 4], 1):
    title, source, author, license_id, note = samples[n-1]
    parent, bench = root/"compare51"/str(n), root/"vos"/str(n)
    path = dest / str(n)
    path.mkdir(exist_ok=True, parents=True)
    meta = json.loads((parent/"top.json").read_text(encoding="utf8"))
    current = json.loads((root/"actual52"/str(n)/"summary.json").read_text(encoding="utf8"))
    assert not current["errors"] and meta["hash"] == current["hash"] == sha256((parent/"video.mp4").read_bytes()).hexdigest()
    assert meta["actual"] == current["actual"] and meta["choices"][0]["peak"] == current["choices"][0]["peak"]
    shutil.copyfile(parent/"video.mp4", path/"video.mp4")
    row = dict(n=n, title=title, source=source, author=author, license=license_id, note=note,
               start=float(meta["actual"]["begin"]), end=float(meta["actual"]["finish"]),
               hash=meta["hash"], webTime=round(current["totalMs"]/1000,1))
    variants = {"old": parent/"top.gif", "web": root/"actual52"/str(n)/"top.gif",
                "cutie": bench/"cutie.gif"}
    if speed:
        from quality import compare
        versions = dict(old="cpu4-fp32", gpu="gpu-fp32", cpu="cpu8-int8-final", fast="gpu-int8-final")
        variants = {key: root/"opt54"/folder/f"{n}.gif" for key, folder in versions.items()}
        row["speed"] = {key: compare(folder, n) for key, folder in versions.items()}
        row["note"] = {
            1: "留意靠下的猫在贴近时能否保留轮廓。",
            2: "对比右侧翻身动作和细尾巴。",
            3: "留意犬耳、前爪和窝垫交界。",
            4: "拖到第 2 帧检查人物蒙版有没有误扣猫身。真实靠近会让面积增长。",
            5: "仔细看眼周和耳尖。前景稳定不等于眼睛保持静止。",
        }[n]
    elif browser:
        folder = root/"web53"/str(index)
        detail = json.loads((folder/"summary.json").read_text(encoding="utf8"))
        assert not detail["errors"] and detail["hash"] == current["hash"]
        assert detail["actual"] == current["actual"] and "Cutie 精细抠图" in detail["result"]
        row["fineTime"] = round(detail["totalMs"]/1000, 1)
        variants["fine"] = folder/"top.gif"
    else:
        variants["sam"] = bench/"sam.gif"
    for key, gif in variants.items():
        shutil.copyfile(gif,path/(key+".gif"))
        row[key] = inspect(gif,path/(key+".png"))
        assert row[key]["ms"] == row["old"]["ms"]
        if key in ("cutie","sam"):
            row[key]["time"] = float((bench/key/"seconds.txt").read_text())
        print(n, key, row[key]["jump"], row[key]["bad"], row[key]["iou"])
    if n==5 and not speed:
        shutil.copyfile(bench/"face.gif", path/"face.gif")
        face=inspect(bench/"face.gif", path/"face.png")
        assert sum(face["ms"]) == sum(row["web"]["ms"])+120
    rows.append(row)
text=json.dumps(rows,ensure_ascii=False)
(dest/"results.json").write_text(text,encoding="utf8")
template=Path(__file__).with_name("masks.html").read_text(encoding="utf8")
(dest/"index.html").write_text(template.replace("'MASK_DATA'",text),encoding="utf8")
