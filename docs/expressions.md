# FramePaw Web 5 · 神态与互动选段实测

2026-12-14。在 [improve/clip-continuity](https://github.com/milars-z/FramePaw/tree/5ed81e1) 上迭代。保留原分支的切镜头、短漏检恢复、遮挡处理、接触物和 APNG 导出。

## 模型调研与选择

| 公开实现 | 实际使用方式 |
| --- | --- |
| [Isa0 猫脸九点模型](https://huggingface.co/Isa0/cat-detection) 与[推理代码](https://huggingface.co/Isa0/cat-detection/blob/main/main.py) | 模型卡标注 MIT。转换时合并外置参数。猫脸裁剪后缩放至 224 × 224，输入 RGB，输出双眼、嘴、两耳各三个点。检查眼距、头部方向、与通用姿态预测的一致性和蒙版覆盖，过滤明显偏离的结果。无法从单点直接测量眼睑开合或嘴巴张角 |
| [MMPose AP-10K 点位定义](https://github.com/open-mmlab/mmpose/blob/main/configs/_base_/datasets/ap10k.py)、[输入输出约定](https://huggingface.co/litert-community/RTMPose-Animal-AP10K-LiteRT)、[ONNX 文件](https://huggingface.co/mlboydaisuke/RTMPose-Animal-AP10K-OpenVINO) | 模型卡标注 Apache 2.0。256 × 256，读取两条 SimCC 响应轴的峰值，反算双眼、鼻尖和两只前爪的位置。用于猫和狗。没通过猫脸九点检查时会降级。狗的口部是鼻下估计区域，耳部取上轮廓附近的观测点，垂耳、侧脸和背影存在误差 |
| [CatFLW 48 点](https://huggingface.co/hugocornellier/cat-face-landmarks) 与 [DogFLW 46 点](https://huggingface.co/hugocornellier/dog-face-landmarks) | 眼睑、唇缘与耳部轮廓更具体。两张模型卡将权重标为 CC BY-NC 4.0。本版本不包含或加载这两组权重。代码、数据和模型的许可应分别检查 |
| [X-Pose](https://github.com/IDEA-Research/X-Pose) | 作为跨物种密集面部定位参考。当前采用可在 CPU 浏览器端运行的 ONNX 组合，未在本机评测 X-Pose |

## 如何推荐

1. 对同一时刻最多三个满足面积和置信度条件的猫狗实例做姿态推理。每秒 4 次完整检测。已找到脸时额外读取中间帧，在相邻锚点稳定时每秒最多 8 次局部观测。导出帧率单独设置。
2. 用眼距、眼轴将每个观察区转换为相对坐标。眼部、耳尖、口鼻周围和鼻梁采样小块亮度，去均值并允许一个网格的偏差。对比位置、纹理与对比度变化，扣除鼻梁同步变化。镜头切换、过大的尺度变化、换轨或关键点来源不同会阻断局部比较。该分数不能区分真实眨眼和快速转头，也没有情绪分类。
3. 对稳定共现的每一对宠物，比较相对距离、靠近速度、鼻尖距离、前爪与同伴蒙版邻近程度和动作幅度。接触发生在二维投影中，不代表确认物理接触。多宠取景锁定共同活动范围。
4. 在最长 8 秒的连续动作中，短于等于 3.25 秒的段保留完整长度，其他段通常取 2.25 秒，互动优先取 2.75 秒。考虑峰值前后的连续反应、清晰度、出镜率和轨迹稳定性，去除重复段后推荐至多 3 段。可展开完整动作或手动调整。规则见 [highlights.js](../src/highlights.js)、[signals.js](../src/signals.js)。
5. 同色、逆光或相互遮挡时，建议与「互动小窗」比较。该模式固定裁剪，不依赖逐帧分割生成透明轮廓，窗口内的人、脚、家居和其他动物都会出现。默认仍为仅宠物透明贴纸。发送前检查每帧。

## 真实同框盲测

选用此前未用于开发的四段公开视频。开发时先使用旧版自带的单猫、双猫分屏样片检查运行。锁定排序规则后才对新视频运行，未先看片挑选精彩时段。每份原素材从 0 秒起最多 20 秒，统一静音、等比缩放至宽 854、24 fps 的 MP4，再由浏览器选第一名。全片下载失败的长视频取足以解码开头 20 秒的原始连续字节。比较页中的原视频即测试输入，完整来源见下表。输出为 360 px、12 fps、白边、无字幕，时间以输入片为基准。

| 原片、作者、所选许可 | 首选区间和峰值（秒） | 首轮实测 | 观察 |
| --- | --- | --- | --- |
| [双猫相拥](https://commons.wikimedia.org/wiki/File:Two_cats_holding_each_other_and_hugging.webm) · the Technophant · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | 0.00–1.75，0.50 | 21 帧，7.23 s | 头部靠近。曝光变化时尾帧全透明，复测去掉尾帧后为 20 帧 |
| [双猫打闹](https://commons.wikimedia.org/wiki/File:Play_fight_between_cats.webmhd.webm) · Erik Zachte · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | 0.29–3.04，1.50 | 33 帧，35.20 s | 选到探身和仰躺回应。一只猫被标为狗，透明版局部漏掉浅色猫 |
| [幼犬玩耍](https://commons.wikimedia.org/wiki/File:Puppiesplaying-tokyoarea-jan7-2020.webm) · Nesnad · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 0.00–2.75，0.25 | 33 帧，36.74 s | 浅色幼犬和窝垫相近，透明版丢失第二只，轨迹编号有跳变。小窗保留互动 |
| [猫与幼猫](https://commons.wikimedia.org/wiki/File:Cat_and_kittens.webm) · Catfan · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | 5.51–7.76，6.50 | 27 帧，28.48 s | 选中单猫凑近镜头，不能算双宠命中。部分帧同时被判为人和猫 |

各组视频和 GIF 改编沿用上述许可，改动包括截取、转码、缩放、去音频、裁剪、分割、量化、描边或固定窗口。测试记录的耗时为本机桌面 Chrome 从开始选文件至生成结束的总耗时，含自动化页面操作。对四段视频的观察不能推断市场喜好、通用准确率或稳定重识别性能。

### 复测与限制

首次盲测后才加入固定互动小窗、近重复人像蒙版冲突检查、默认模式首尾空帧修剪。没有按测试样片修改推荐排序或手选时间。复测仅用于验证问题修复，不能当成新一轮盲测。三组输出的首选起止点和峰值均相同。解码全部 12 个 GIF，首轮分别含 21、33、33、27 个不同画面。复测透明版分别为 20、33、33、27 帧，无全透明帧。第四组首轮有 9 帧可见面积低于画布的 7%，复测为 0 帧；该计数只表示大范围擦除减少。个别帧仍会带入人的脚部。保留原景的互动小窗能减少遮挡导致的断裂，背景也会显示原始运动。

### 本地开发复现

从有权处理的视频生成测试用 MP4，按表中顺序放入 .cache/films。运行 npm start 后，在另一终端执行下列命令。测试脚本通过 Chrome 的文件选择控件导入，每次只自动取第一项。不要拿个人素材做公开报告。

```powershell
node tests/blind.mjs .cache/films/hug.mp4 .cache/films/play.mp4 .cache/films/dogs.mp4 .cache/films/family.mp4
```

首轮测量记录与实际输出保存在本地对照资料中，当前分支执行的是修正版。使用 BENCH_DIR 指定另一轮结果目录，BENCH_MODE=framed 测试小窗。tools/comparison.py 仅用于这四个有署名的片源，要求 .cache/evaluation、.cache/corrected、.cache/framed 三份记录的输入摘要与首选项逐一相符。结果和输入不进入 Git。普通页面没有测试脚本和磁盘写入步骤。
