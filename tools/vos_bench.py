"""Developer-only CPU benchmark. No downloads. Use tests/capture.mjs on the public clips first."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys
import time
from unittest.mock import patch

import numpy as np
from PIL import Image
import torch

ROOT = Path(__file__).resolve().parents[1] / ".cache" / "vos"
sys.path[:0] = [str(ROOT / "upstream"), str(ROOT / "Cutie")]
torch.set_num_threads(5)


def input_frames(folder):
    meta = json.loads((folder / "input.json").read_text())
    f = meta["kept"][0]
    x, y, w, h = [f["frame"][k] for k in "xywh"]
    images = np.stack([np.array(Image.open(folder / f"{i}.png").convert("RGB"))[y:y+h, x:x+w]
                       for i in range(len(meta["kept"]))])
    return images, seed_masks(f["selected"], x, y, w, h), (x, y)


def seed_masks(objects, x, y, w, h):
    masks = []
    for a in objects:
        m = np.array(a["mask"], np.uint8).reshape(64, 64)
        yy, xx = np.mgrid[:64, :64] * 8 + 4
        valid = (xx >= a["x"]-4) & (xx <= a["x"]+a["w"]+4) & (yy >= a["y"]-4) & (yy <= a["y"]+a["h"]+4)
        full = Image.fromarray(m * valid).resize((512, 512), Image.Resampling.BILINEAR)
        masks.append(np.array(full)[y:y+h, x:x+w] > 127)
    return np.stack(masks)


def sam_infer():
    from sam2.build_sam import build_sam2_video_predictor
    checkpoint = ROOT / "tiny.pt"
    if sha256(checkpoint.read_bytes()).hexdigest() != "7402e0d864fa82708a20fbd15bc84245c2f26dff0eb43a4b5b93452deb34be69":
        raise ValueError("Invalid SAM 2.1 checkpoint")
    model = build_sam2_video_predictor("configs/sam2.1/sam2.1_hiera_t.yaml",
                                       str(checkpoint), device="cpu", apply_postprocessing=False)
    def infer(images, masks):
        # Same decoded pixels as the web build. Skip JPEG re-encoding.
        def load(**_):
            n = model.image_size
            frames = np.stack([np.asarray(Image.fromarray(im).resize((n,n))) for im in images])
            data = torch.from_numpy(frames).permute(0,3,1,2).float()/255
            data -= torch.tensor([.485,.456,.406])[:,None,None]
            data /= torch.tensor([.229,.224,.225])[:,None,None]
            return data, images.shape[1], images.shape[2]
        with patch("sam2.sam2_video_predictor.load_video_frames", load):
            state = model.init_state(video_path="memory")
        for i, mask in enumerate(masks, 1):
            model.add_new_mask(state, frame_idx=0, obj_id=i, mask=mask)
        for i, ids, logits in model.propagate_in_video(state):
            yield i, (logits[:,0]>0).any(dim=0).cpu().numpy()
    return infer


def cutie_model():
    from omegaconf import OmegaConf
    from cutie.model.cutie import CUTIE
    from cutie.model.utils import resnet
    weights = ROOT / "cutie-ready.pth"
    if not weights.exists():
        weights = ROOT / "cutie.pth"
    if sha256(weights.read_bytes()).hexdigest() != "9c05402ee36d3a356fb72715d263ba7e1ea06ad3bada48c1306491792da43023":
        raise ValueError("Invalid Cutie checkpoint")
    config = ROOT / "Cutie" / "cutie" / "config"
    cfg = OmegaConf.load(config / "eval_config.yaml")
    cfg.model = OmegaConf.load(config / "model" / "base.yaml")
    cfg.mem_every, cfg.use_long_term = 5, False
    # Full weights below include both backbones. Do not fetch separate ImageNet checkpoints.
    def offline(factory):
        return lambda pretrained=True, **kw: factory(pretrained=False, **kw)
    with patch.object(resnet, "resnet18", offline(resnet.resnet18)), patch.object(resnet, "resnet50", offline(resnet.resnet50)):
        model = CUTIE(cfg).eval()
    model.load_state_dict(torch.load(weights, map_location="cpu", weights_only=True), strict=True)

    return model, cfg


def cutie_infer():
    from cutie.inference.inference_core import InferenceCore
    model, cfg = cutie_model()

    def infer(images, masks):
        processor = InferenceCore(model, cfg)
        labels = torch.from_numpy((masks*np.arange(1,len(masks)+1)[:,None,None]).max(0)).long()
        for i, image in enumerate(images):
            rgb = torch.from_numpy(image).permute(2,0,1).float()/255
            prob = processor.step(rgb, labels, list(range(1,len(masks)+1))) if not i else processor.step(rgb)
            yield i, (prob.argmax(dim=0)>0).cpu().numpy()
    return infer


@torch.inference_mode()
def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("model", choices=["sam", "cutie"])
    parser.add_argument("ids", nargs="+", type=int)
    args = parser.parse_args()
    infer = sam_infer() if args.model=="sam" else cutie_infer()
    for num in args.ids:
        folder = ROOT / str(num)
        images, masks, (x,y) = input_frames(folder)
        dest = folder / args.model
        dest.mkdir(exist_ok=True)
        start = time.perf_counter()
        results = []
        for i, mask in infer(images, masks):
            assert i==len(results)
            results.append(mask)
        elapsed = round(time.perf_counter()-start, 2)
        assert len(results)==len(images)
        for i, m in enumerate(results):
            full = Image.new("L",(512,512))
            full.paste(Image.fromarray(m.astype(np.uint8)*255),(x,y))
            full.save(dest/f"{i}.png")
        (dest/"seconds.txt").write_text(str(elapsed))
        print(num, args.model, len(images), elapsed, flush=True)


if __name__ == "__main__":
    run()
