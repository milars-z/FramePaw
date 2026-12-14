"""Compress Cutie parameters only. Keep recurrent states, logits and arithmetic in FP32."""
import argparse
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

ROOT = Path(__file__).resolve().parents[1]


def pack(path, dest, precision):
    model = onnx.load(path)
    graph = model.graph
    tensors, casts = [], []
    for tensor in graph.initializer:
        if (tensor.data_type != TensorProto.FLOAT or len(tensor.dims) not in (2, 4)
                or len(tensor.raw_data) < 4096):
            tensors.append(tensor)
            continue
        name = tensor.name
        w = numpy_helper.to_array(tensor)
        use_int = precision == 'int8' or (precision == 'mixed' and path.stem != 'cutie-image')
        if use_int:
            # Per output channel for convolution, per column for linear projections.
            axes = (1, 2, 3) if w.ndim == 4 else (0,)
            scale = np.maximum(np.abs(w).max(axis=axes, keepdims=True) / 127, np.float32(1e-12))
            packed = np.rint(w / scale).clip(-127, 127).astype(np.int8)
            tensors.append(numpy_helper.from_array(scale.astype(np.float32), name + '_scale'))
        else:
            packed = w.astype(np.float16)
        tensors.append(numpy_helper.from_array(packed, name + '_packed'))
        # Constant Cast + Mul is folded at session creation, no per-frame activation quantization.
        output = name + '_float' if use_int else name
        casts.append(helper.make_node('Cast', [name + '_packed'], [output], to=TensorProto.FLOAT))
        if use_int:
            casts.append(helper.make_node('Mul', [output, name + '_scale'], [name]))
    del graph.initializer[:]
    graph.initializer.extend(tensors)
    nodes = casts + list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes)
    onnx.checker.check_model(model)
    onnx.save(model, dest)
    print(dest.name, dest.stat().st_size)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('precision', choices=['int8', 'fp16', 'mixed'])
    parser.add_argument('--dest', type=Path, default=ROOT / 'public')
    args = parser.parse_args()
    args.dest.mkdir(parents=True, exist_ok=True)
    for part in ('image', 'write', 'read'):
        pack(ROOT / 'public' / f'cutie-{part}.onnx',
             args.dest / f'cutie-{args.precision}-{part}.onnx', args.precision)
