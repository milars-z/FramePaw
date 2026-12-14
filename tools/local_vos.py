"""Read one short clip on stdin; return only PNG alpha masks on stdout."""
import base64
import io
import json
import sys

import numpy as np
import torch
from PIL import Image
from vos_bench import sam_infer, cutie_infer, seed_masks


def read_png(encoded):
    return np.asarray(Image.open(io.BytesIO(base64.b64decode(encoded))).convert('RGB'))


@torch.inference_mode()
def main():
    data = json.load(sys.stdin)
    x, y, w, h = [data["frame"][k] for k in "xywh"]
    images = np.stack([read_png(im)[y:y+h, x:x+w] for im in data["images"]])
    masks = seed_masks(data["seed"],x,y,w,h)
    infer = {"sam": sam_infer, "cutie": cutie_infer}[sys.argv[1]]()
    out = []
    for i, mask in infer(images, masks):
        if not mask.any():
            out.append(None)
            continue
        full = Image.new("L", (512, 512))
        full.paste(Image.fromarray(mask.astype(np.uint8)*255), (x,y))
        stream = io.BytesIO()
        full.save(stream, format="PNG")
        out.append(base64.b64encode(stream.getvalue()).decode("ascii"))
    print(json.dumps(out))


if __name__ == "__main__":
    main()
