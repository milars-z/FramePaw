"""Export the official Cutie Base Mega checkpoint as three portable graphs."""
from pathlib import Path
from unittest.mock import patch
import torch
import torch.nn.functional as F
import onnx
from vos_bench import cutie_model
from cutie.model.utils.memory_utils import get_similarity

SIZE = 384
GRID = SIZE // 16
OUTPUT = Path(__file__).resolve().parents[1] / "public"


class Graph(torch.nn.Module):
    def __init__(self, net):
        super().__init__()
        self.net = net


class Encoder(Graph):
    def forward(self, image):
        features, pix = self.net.encode_image(image)
        key, shrink, selection = self.net.transform_key(features[0])
        return (*features, pix, key, shrink, selection)


class Memorize(Graph):
    def forward(self, image, pix, sensory, mask):
        values, state, objects, _ = self.net.encode_mask(image, pix, sensory, mask)
        return values.flatten(1, 2).flatten(2), state, objects


class Decode(Graph):
    def forward(self, f16, f8, f4, pix, key, selection, sensory, last, keys, shrinks,
                values, objects, active):
        sim = get_similarity(keys, shrinks, key, selection)
        top, indices = torch.topk(sim, 30, dim=1)
        affinity = torch.zeros_like(sim).scatter(1, indices, top.softmax(1))
        pixels = torch.bmm(values, affinity).view(1, 2, 256, GRID, GRID)
        pixels = self.net.pixel_fusion(pix, pixels, sensory, last)
        read, _ = self.net.readout_query(pixels, objects.unsqueeze(2), selector=active)
        state, _, prob = self.net.segment([f16, f8, f4], read, sensory, selector=active)
        return prob[:, 1:], state


_interpolate = F.interpolate


def interpolate(x, size=None, scale_factor=None, mode="nearest", **kwargs):
    # For exact integer downscaling, area resampling is block averaging.
    if mode == "area":
        h, w = map(int, x.shape[-2:])
        a, b = map(int, size) if size is not None else (int(h * scale_factor), int(w * scale_factor))
        assert h % a == w % b == 0
        return F.avg_pool2d(x, (h // a, w // b))
    return _interpolate(x, size=size, scale_factor=scale_factor, mode=mode, **kwargs)


def export(name, module, args, inputs, outputs, dynamic=None):
    path = OUTPUT / ("cutie-" + name + ".onnx")
    torch.onnx.export(module.eval(), args, path, input_names=inputs.split(),
                      output_names=outputs.split(), opset_version=17, dynamo=False,
                      dynamic_axes=dynamic, external_data=False)
    onnx.checker.check_model(str(path))
    print(name, path.stat().st_size, flush=True)


@torch.no_grad()
def run():
    torch.backends.mha.set_fastpath_enabled(False)
    net, _ = cutie_model()
    image = torch.rand(1, 3, SIZE, SIZE)
    sensory = torch.zeros(1, 2, 256, GRID, GRID)
    mask = torch.rand(1, 2, SIZE, SIZE)
    enc, mem = Encoder(net), Memorize(net)
    features = enc(image)
    f16, f8, f4, pix, key, shrink, selection = features
    values, state, objects = mem(image, pix, sensory, mask)
    export("image", enc, (image,), "image", "f16 f8 f4 pix key shrink selection")
    export("write", mem, (image, pix, sensory, mask), "image pix sensory mask", "values state objects")
    export("read", Decode(net),
           (f16, f8, f4, pix, key, selection, state, mask, key.flatten(2), shrink.flatten(2),
            values, objects, torch.ones(1, 2, 1, 1)),
           "f16 f8 f4 pix key selection sensory last keys shrinks values objects active",
           "mask state", {k: {2: "memory"} for k in ["keys", "shrinks", "values"]})


if __name__ == "__main__":
    with patch.object(F, "interpolate", interpolate):
        run()
