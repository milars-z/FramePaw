"""Fetch pinned public models for local inference. No user media is read."""
from pathlib import Path
import hashlib
import urllib.request
import onnx

root = Path(__file__).resolve().parents[1]
cache = root / '.cache'
cache.mkdir(exist_ok=True)
cat_url = 'https://huggingface.co/Isa0/cat-detection/resolve/df0b32f90bc93e68b2fa2da6596885b54bf11ec7/'
pose_url = 'https://huggingface.co/mlboydaisuke/RTMPose-Animal-AP10K-OpenVINO/resolve/07f3d5e0bea7d1d940a428247f6724c7faea7f83/rtm_animal_fp16.onnx'


def verified(name, url, sha):
    path = cache / name
    if not path.is_file():
        print('Fetching', name)
        with urllib.request.urlopen(url, timeout=300) as response:
            data = response.read(60_000_000)
        if hashlib.sha256(data).hexdigest() != sha:
            raise ValueError('Download incomplete: ' + name)
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        raise ValueError(f'Check SHA256 or replace incomplete file: {path}')
    return path


def prepare():
    name = 'cat_landmark_model.onnx'
    path = verified(name, cat_url + name, '446a321ee740f26a2bc5b968a1a6710a8840834778c7a673d4654ffb7be9be33')
    verified(name+'.data', cat_url+name+'.data', '5520c504308b55a0d3a945c3391f106ddee5a9f3edf5c7f71a83f10f34e5552b')
    model = onnx.load(path)
    onnx.checker.check_model(model)
    onnx.save(model, root / 'public/cat9.onnx')
    path = verified('pose-ready.onnx', pose_url, '401a657ea5aefcef95ebf321fe62906fb9d9322a484e26dd2bb0b4f49438a91f')
    model = onnx.load(path, load_external_data=False)
    onnx.checker.check_model(model)
    (root / 'public/pose.onnx').write_bytes(path.read_bytes())


if __name__ == '__main__':
    prepare()
