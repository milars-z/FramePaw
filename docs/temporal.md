# Web 5.2 · 轮廓连续性和神态特写

## 使用和隐私

便携版双击启动帧爪.cmd，访问 http://127.0.0.1:8771/ 。普通网页没有 SAM 或 Cutie 依赖。选择「仅宠物」即启用逐帧稳定。彩色预览按每秒四次分析结果显示单只宠物，前后两侧都支持时才压制孤立的异常膨胀。导出按所选帧率重新检测并稳定所选目标的联合蒙版。预览和导出不完全一致。互动小窗保留场景，人物和隐私信息也可能入镜。

单宠选择「镜头 → 神态特写」可试用稳定特写。人脸般的表情没有被合成，眼周和胡须取自原片。脸部锚点足够稳定时使用中位位置、固定缩放和少量头顶余量。脸部轻锐化限定在非像素风、非透明边缘，避免放大白边。定位不准可手动点脸。推荐选段的「更多设置 → 峰值停顿」把峰值的播放时间增加 120 ms，只延长一次，不增加帧数。手选片段不自动指定峰值。

网页在浏览器内计算。下方精细模式是可选的本机命令行工具。它用隔离的无头 Chrome 从 dist 加载素材，Playwright 在本机拦截静态请求，不开监听端口。选段帧通过进程管道交给本机 Python，返回蒙版后由同一渲染器导出。只显式写入指定 GIF，拒绝覆盖已有文件。浏览器和系统可能使用临时缓存。实验脚本则会把授权测试片和蒙版落在 .cache，请勿用私人素材执行实验脚本。

## 方案和实测

- [SAM 2.1 Tiny](https://github.com/facebookresearch/sam2/tree/2b90b9f5ceec907a1c18123530e92e794ad901a4) 的 [视频预测器](https://github.com/facebookresearch/sam2/blob/2b90b9f5ceec907a1c18123530e92e794ad901a4/sam2/sam2_video_predictor.py) 允许以帧上的蒙版为提示，逐对象向后传播。本文用原生 1024 输入、CPU、关闭依赖扩展的后处理。首轮使用的 sam2 1.1.0 源码包由第三方打包，已逐文件比对所用 Python 代码与 2.1 配置，和上述官方提交一致。复现入口直接使用官方仓库。官方模型权重采用 Apache 2.0，见[项目说明](https://github.com/facebookresearch/sam2#license)。
- [Cutie](https://github.com/hkchengrex/Cutie/tree/ec5cdd4cf16f75c73ad785a2f96fb97dbad4125a) 的 [InferenceCore](https://github.com/hkchengrex/Cutie/blob/ec5cdd4cf16f75c73ad785a2f96fb97dbad4125a/cutie/inference/inference_core.py) 接收实例编号图，再通过图像特征和对象记忆分割后续帧。使用 Base Mega、512 × 288、每 5 帧写入记忆，短片关闭长时记忆。完整权重严格加载，不额外下载 ResNet。代码仓库为 MIT，未引入交互 GUI。这里未对独立权重和训练数据作商业授权保证。
- 浏览器版继续用已有模型。temporal.js 在 64 × 64 颜色网格上匹配邻域，按运动对齐上一张已接受的轮廓和下一次观察。联合面积突增且单一轨迹膨胀时，短时提高历史权重，最多 1.15 秒。用置信度限制变化速度，空间突变、换镜头、真实离开、无共同目标时重置。跳变限制针对内部网格，不能保证最终像素面积绝对不变。人物遮挡与贴纸描边发生在不同阶段，白边绘制前额外筛掉弱透明像素。未把 SAM 或 Cutie 转为 Web 模型。

与 5.1 相同的五组公开样片，全是回归样本。每组先固定时间、帧率和取景。网页从完整输入复跑，SAM 和 Cutie 接收相同的浏览器解码帧以及首帧自动蒙版，各自传播到末帧。两者保留 5.2 的人物扣除与渲染步骤。比较默认白边 GIF，360 px、12 fps，不启用峰值停顿。原片署名与许可见 [selection.md](selection.md) 和便携包的对照页。仅用于研究，未将这些媒体推送到仓库。

| 场景 | 5.1 | 5.2 | SAM 2.1 | Cutie | SAM 跟踪秒 | Cutie 跟踪秒 |
|---|---:|---:|---:|---:|---:|---:|
| 猫挤在一起 | 86.4% | 9.8% | 1.7% | 1.7% | 143.46 | 9.59 |
| 猫玩轨道 | 8.0% | 6.8% | 7.2% | 7.6% | 131.93 | 8.12 |
| 幼犬与窝垫 | 112.2% | 10.4% | 5.0% | 5.0% | 120.80 | 8.43 |
| 猫与人脚 | 78.7% | 17.7% | 42.9% | 43.0% | 77.15 | 5.45 |
| 眯眼 | 1.3% | 1.5% | 1.1% | 1.1% | 77.86 | 5.38 |

百分比为逐帧解码后不透明面积 A 的最大相邻变化 |A(t)−A(t−1)| / A(t−1)，不跨循环接缝。五组共 136 次相邻转换，超过 20% 的次数依次为 20、0、1、1。结果文件还列出相邻蒙版平均 IoU、每帧像素数和时长。匀速运动也会改变重合度。面积平稳不代表轮廓准确，暂未使用人工逐帧标注。多人交叉、身体被遮、误分类、首帧漏检或目标后来才入场均可能失败。交互物品在透明模式下仍可能缺失。特写不等同于情绪识别。

时间为本机 Windows、PyTorch 2.13 CPU、5 个线程、单次前向跟踪，含输入变换，排除权重加载、浏览器检测、文件读取和 GIF 编码。两种模型输入分辨率不同，存在其他并行任务。网页完整处理五组的用时约 22.6–44.9 秒。跟踪另需时间，不可把跟踪耗时当作完整出图时间。

## 可选精细模式

本机项目已准备两种权重。进入 FramePaw 源码根目录执行以下任一个命令。第二个参数是输入视频，第三个是新文件路径。默认选择自动首选和首帧可见的目标。没有手选界面，首帧没有宠物或检测到切镜头会拒绝。模型输出空帧会回退到该帧网页蒙版。优先尝试 Cutie。浏览器单线程分析可能比网页慢。

```powershell
node tools/hq.mjs cutie "input.mp4" "output-cutie.gif"
node tools/hq.mjs sam "input.mp4" "output-sam.gif"
```

新机器先按 README 完成源码构建并安装本机 Chrome，或将便携包的 dist 放入解压后的源码根目录并执行 npm ci --ignore-scripts。另建 Python 环境，按需准备下面的一种或两种模型。便携包不含这两个可选模型或 PyTorch。命令需要网络，后续生成可离线运行。

```powershell
python -m venv .vos
$env:FRAMEPAW_PYTHON = (Resolve-Path .vos/Scripts/python.exe).Path
& $env:FRAMEPAW_PYTHON -m pip install -r requirements-vos.txt
New-Item -ItemType Directory -Force .cache/vos | Out-Null

# Cutie
git clone https://github.com/hkchengrex/Cutie.git .cache/vos/Cutie
git -C .cache/vos/Cutie checkout ec5cdd4cf16f75c73ad785a2f96fb97dbad4125a
curl.exe -fL https://github.com/hkchengrex/Cutie/releases/download/v1.0/cutie-base-mega.pth -o .cache/vos/cutie-ready.pth

# SAM 2.1 Tiny
git clone --filter=blob:none --no-checkout https://github.com/facebookresearch/sam2.git .cache/vos/upstream
git -C .cache/vos/upstream sparse-checkout set sam2
git -C .cache/vos/upstream checkout 2b90b9f5ceec907a1c18123530e92e794ad901a4
curl.exe -fL https://dl.fbaipublicfiles.com/segment_anything_2/092824/sam2.1_hiera_tiny.pt -o .cache/vos/tiny.pt
```

模型加载前自动核对 SHA-256。新终端请重新设置 FRAMEPAW_PYTHON 或激活 .vos。Cutie 在新版 torch 上可能打印旧版 autocast 兼容警告。

## 复现实验

开发者可按 selection.md 生成 .cache/compare51。启动旧版 8769 并执行 node tests/capture.mjs，生成 .cache/vos/1 到 5 的原始解码帧与检测记录。使用装有可选依赖的 Python 执行下列命令。运行新版服务后将 FRAMEPAW_URL 设为其地址，例如 http://127.0.0.1:8771/ 。

```powershell
python tools/vos_bench.py sam 1 3 5 4 2
python tools/vos_bench.py cutie 1 3 5 4 2
$env:FRAMEPAW_URL = 'http://127.0.0.1:8771/'
node tests/replay.mjs web sam cutie face
$env:BENCH_DIR = 'actual52'
node tests/blind.mjs .cache/compare51/1/video.mp4 .cache/compare51/2/video.mp4 .cache/compare51/3/video.mp4 .cache/compare51/4/video.mp4 .cache/compare51/5/video.mp4
python tools/masks.py
node tests/masks.mjs
```

tools/masks.py 校验相同片源、时刻和播放时长，生成 .cache/masks52/index.html 和 results.json。tests/masks.mjs 验证对照页、视频回放、移动版及真实网页特写输出。
