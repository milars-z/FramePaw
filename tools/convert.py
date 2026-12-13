"""Convert a pinned Apache 2.0 OpenVINO RTMDet-Ins-tiny graph to browser ONNX.
The detection and instance heads are returned before NMS. No third-party code is executed.
"""
import hashlib
from pathlib import Path
import xml.etree.ElementTree as ET
import urllib.request
import json

root = Path(__file__).resolve().parents[1]
cache = root / '.cache'
cache.mkdir(exist_ok=True)
import numpy as np
import onnx
from onnx import helper as h, numpy_helper as nh

url = 'https://huggingface.co/OpenVINO/rtmdet_inst_tiny-fp16-ov/resolve/9e258e17e93bda7ff0373d24bc514dbe53582c3f/rtmdet_inst_tiny.'
def source(ext, sha):
    p = cache / ('rtmdet_inst_tiny.' + ext)
    if not p.exists():
        with urllib.request.urlopen(url + ext, timeout=120) as r:
            data = r.read(30_000_000)
    else:
        data = p.read_bytes()
    if hashlib.sha256(data).hexdigest() != sha:
        raise ValueError(f'{p} 校验失败')
    if not p.exists():
        p.write_bytes(data)
    return data

xml = ET.fromstring(source('xml','b431b449dc937d5df708018a958d7b7c351c26b9fc9e3f56304494648d59bdd5'))
weights = source('bin','ab16efd29dd8ef0b24bf730c1c926a7fdead0f190abbed721d4d97b73c59904e')
layers = xml.findall('./layers/layer')
edges = [[] for _ in layers]
for e in xml.findall('./edges/edge'):
    edges[int(e.get('to-layer'))].append((int(e.get('to-port')),int(e.get('from-layer'))))
# kernels, class logits, distances in units of stride, shared mask prototypes
outputs = [427,509,591,627,692,757,811,825,839,1193]
def name(i):
    return 'x'+str(i)
def shape(i):
    return [max(1,int(d.text)) for d in layers[i].findall('output/port/dim')]
def vec(s):
    return list(map(int,s.split(',')))
def tensor(i):
    return h.make_tensor_value_info(name(i),onnx.TensorProto.FLOAT,shape(i))

def export(size):
    nodes, init, done = [], [], set()
    def const(key,v):
        init.append(nh.from_array(np.array(v,np.float32),key))
        return key
    def visit(i):
        dest = name(i)
        if i in done:
            return dest
        done.add(i)
        node = layers[i]
        t = node.get('type')
        if t == 'Parameter':
            return dest
        attr = node.find('data')
        parents = [k for _,k in sorted(edges[i])]
        if t in ('ReduceMean','Interpolate','HardSigmoid'):
            parents = parents[:1]
        if t == 'Convert':
            d = layers[parents[0]].find('data')
            assert d.get('element_type')=='f16'
            v = np.frombuffer(weights, '<f2', int(d.get('size'))//2, int(d.get('offset'))).reshape(shape(i))
            if v.ndim==5:
                v=v[:,0]
            return const(dest,v)
        args = [visit(k) for k in parents]
        kw = {}
        if t in ('Convolution','GroupConvolution','MaxPool'):
            kw = dict(strides=vec(attr.get('strides')),pads=vec(attr.get('pads_begin'))+vec(attr.get('pads_end')))
            if t=='MaxPool':
                kw['kernel_shape']=vec(attr.get('kernel'))
            else:
                kw['group']=shape(i)[1] if t=='GroupConvolution' else 1
                t='Conv'
        elif t=='Interpolate':
            ratio=shape(i)[-1]/shape(parents[0])[-1]
            args += ['',const(dest+'_scale',[1,1,ratio,ratio])]
            kw = dict(mode=attr.get('mode').split('_')[0],coordinate_transformation_mode=attr.get('coordinate_transformation_mode'),nearest_mode='floor')
            t='Resize'
        elif t=='Swish':
            nodes.append(h.make_node('Sigmoid',args,[dest+'s']))
            args.append(dest+'s')
            t='Mul'
        elif t=='Concat':
            kw['axis']=int(attr.get('axis'))
        elif t=='HardSigmoid':
            kw=dict(alpha=1/6,beta=.5)
        elif t=='ReduceMean':
            kw=dict(axes=[2,3],keepdims=1)
        elif t=='Multiply':
            t='Mul'
        elif t!='Add':
            raise ValueError(t)
        nodes.append(h.make_node(t,args,[dest],**kw))
        return dest
    for i in outputs:
        visit(i)
    def scaled(i):
        x=tensor(i)
        for d in x.type.tensor_type.shape.dim[2:]:
            d.dim_value=d.dim_value*size//640
        return x
    g=h.make_graph(nodes,'FramePaw-RTMDet-Ins',[scaled(0)],[scaled(i) for i in outputs],init)
    model=h.make_model(g,opset_imports=[h.make_opsetid('',17)],ir_version=9)
    onnx.checker.check_model(model, full_check=True)
    onnx.save(model, root/'public'/'pet.onnx')

export(512)
cat = ET.parse(root/'tools'/'cat.xml').find('cascade')
def numbers(a):
    return list(map(float,a.split()))
features=[[numbers(r.text) for r in f.find('rects')] for f in cat.find('features')]
stages=[]
for stage in cat.find('stages'):
    weak=[]
    for tree in stage.find('weakClassifiers'):
        _,_,i,t=numbers(tree.findtext('internalNodes'))
        weak.append([t,*numbers(tree.findtext('leafValues')),features[int(i)]])
    stages.append([float(stage.findtext('stageThreshold')),weak])
(root/'public'/'cat.json').write_text(json.dumps(stages,separators=(',',':')))
print('OK', (root/'public'/'pet.onnx').stat().st_size)
