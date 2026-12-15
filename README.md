# 帧爪 FramePaw Web 5.4

[查看 5.4.0 版本总结与实测记录](CHANGELOG.md)

在浏览器中把宠物视频做成 GIF。原片留在当前标签页。只需选择视频、点选动作、生成并下载。无需第三方 API、密钥、用户账号、云端推理或上传服务器。

[5.4 量化、硬件选择与实测](docs/speed.md) · [Cutie 与 SAM 的区别](docs/cutie-vs-sam.md) · [5.3 浏览器 Cutie 部署与实测](docs/cutie-web.md) · [5.2 稳定蒙版、SAM 2.1 和 Cutie 实测及安装](docs/temporal.md) · [选段偏好与五组实测](docs/selection.md) · [神态选段和盲测](docs/expressions.md) · [Web 4 模型与实测](docs/research.md) · [素材与许可](docs/NOTICE.txt) · [项目仓库](https://github.com/milars-z/FramePaw)

## 使用

- 「仅宠物」默认逐帧稳定轮廓，抑制突然吞入背景或丢失一部分身体。单宠可选「神态特写」，推荐片段还能在更多设置中让峰值多停 0.12 秒。
- 在「仅宠物」下勾选「Cutie 精细抠图」，导出时才在浏览器内加载约 37 MiB 的额外模型。导出时根据浏览器提供的适配器和片段长度选择 WebGPU 或 CPU，结果页显示实际路径。建议桌面 Chrome。便携版已包含，源码版按 [网页 Cutie 构建指南](docs/speed.md) 准备可选权重。网页运行无需 Python。原有 [Cutie 与 SAM 2.1 命令行](docs/temporal.md) 仍可使用。
- 展示最多三张候选缩略图。如果片中有多类足够强的候选，可以切换综合、神态、互动或动作优先。只对当前视频生效。导出时优先保留峰值采样。
- 识别到缺帧、轮廓突变或远距离互动时，会提醒检查透明抠图。小窗模式需要主动选择。检测到人时请留意隐私，模型不能保证识别和排除所有人物。

- 导入后默认选中推荐得分最高的片段。最多显示三个首选，标注峰值和推荐原因。可以展开完整动作，保留原有连续片段。勾选「面部定位」检查双眼、耳朵和嘴部的估计位置。彩色标记只在编辑时显示。
- 想保留互相遮挡的动作，可在「保留内容」里选「互动小窗」。固定窗口内会显示原视频中的背景、其他动物和人，导出后请先检查。透明模式也可能残留旁人的手脚。面部变化只是候选线索，不能用来判断宠物情绪或健康。

- 推荐最新桌面 Chrome 或 Edge。支持浏览器能解码的 MP4、WebM 等，最大 300 MB、0.4–180 秒。建议先用 3–10 秒的片段。视频解码能力取决于浏览器和系统。没有内置转码服务。
- 打开页面，先试“盯紧小玩具”或“两只一起玩”。彩色蒙版、编号、标签颜色对应同一条轨迹。色条显示该目标的主色。按标签开关宠物，点蒙版里的脸指定特写中心。多人或多宠同框时人的移动不参与取景。
- 默认白边透明贴纸。可换原色或像素，添加字幕。静止原景和同时选中多只宠物时固定机位。某些手、尾巴、遮挡和同色宠物可能分割不准。若自动取景不理想，可选完整动作或手动点脸。
- 更多设置支持 0.4–10 秒、自选 5–24 fps、240/360/480 px、往返、灵敏识别、0–100 的颜色及像素简化。浏览器版优先重现真实动作。旧 Q3 的模板招爪、批量比较、绑定角色和本地项目历史不在此版内。
- 自动选段先找同镜头的连续动作（最长 8 秒），较长的连续片段优先在动作较轻的位置切开。生成时仅在相邻可靠识别属于同一只宠物、画面没有跨镜头且位置与外观相符时，尝试补齐 1–2 帧短漏检；长遮挡或真实离开画面不补。自动切点来自每秒 4 次的抽样，可在更多设置手动微调。
- 自动取景默认保留身体范围；选择神态特写或手动点脸仍可缩近。轮廓修补只保留与身体连通的高置信外缘，并填补孤立小孔，使用当帧原始像素；不会生成画面外或真实遮挡的身体。
- 生成前复查片段里的短暂遮挡。默认最多从片段的一端缩短约四分之一，不删中间帧；也可选择完全保留或尝试邻帧修补。修补保障条件不足会保留原状，不调用云端模型。
- 「仅宠物」保留原有抠图。「场景交互」用原片像素保留与宠物接触的局部遮挡层，不补画脸、不保留整个人或原背景。优先保留裸手，衣袖和工具并不保证保留。对单只宠物启用，片段不会为躲遮挡而自动缩短；完全遮挡或多人交叉没有保证。交互默认导出柔边动态 PNG（至多 360 px / 15 fps），也可手选 GIF。
- 一次生成一个选段。生成后原片和分析结果释放，继续调整需重选视频。刷新、关闭或清空前请下载 GIF。

## 运行与构建

已拿到 Windows 便携包的用户，解压后双击“启动帧爪.cmd”。5.4 便携版网页在 http://127.0.0.1:8776/ 。在启动窗口按 Ctrl+C 或运行“停止帧爪.cmd”。此包已包含模型和运行时，运行时无需下载。旧版 8766 仍采用磁盘项目目录，请核对地址。

以下命令默认构建标准版。要启用网页精细抠图，请再执行 [Cutie 导出和压缩步骤](docs/speed.md)。从 GitHub 源码构建，推荐 [Node.js 22 x64](https://nodejs.org/en/download) 和 [Python 3.13 x64](https://www.python.org/downloads/)。首次准备需联网或预先备齐下列文件。下面是 Windows PowerShell 命令。

```powershell
git clone --branch improve/expression-highlights https://github.com/milars-z/FramePaw.git
Set-Location FramePaw
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm ci --ignore-scripts
.\.venv\Scripts\python.exe tools/convert.py
.\.venv\Scripts\python.exe tools/landmarks.py
npm run build
npm start
```

macOS / Linux 使用 python3 创建环境，把 .venv 的 Python 路径替换为 .venv/bin/python。已激活虚拟环境时可用 npm run model 生成模型。打开 http://127.0.0.1:8768/ 。换端口先在 PowerShell 设置 `$env:PORT = '8877'`。从源码启动用 Ctrl+C 停止。不得直接双击 HTML，Worker、WASM 和模型需通过同源 HTTP 服务读取。

### 大文件、下载与校验

新增权重由 tools/landmarks.py 校验并准备。自动下载失败时，可从以下固定链接手动下载，使用指定的本地文件名，再运行上述构建步骤。

| 文件 | 本地路径 |
| --- | --- |
| [动物关键点，54.9 MB](https://huggingface.co/mlboydaisuke/RTMPose-Animal-AP10K-OpenVINO/resolve/07f3d5e0bea7d1d940a428247f6724c7faea7f83/rtm_animal_fp16.onnx) | .cache/pose-ready.onnx |
| [猫脸图结构，0.3 MB](https://huggingface.co/Isa0/cat-detection/resolve/df0b32f90bc93e68b2fa2da6596885b54bf11ec7/cat_landmark_model.onnx) | .cache/cat_landmark_model.onnx |
| [猫脸权重，6.2 MB](https://huggingface.co/Isa0/cat-detection/resolve/df0b32f90bc93e68b2fa2da6596885b54bf11ec7/cat_landmark_model.onnx.data) | .cache/cat_landmark_model.onnx.data |

生产版本将三项打包成 pose.onnx、cat9.onnx 两个文件。SHA-256 记录在 [landmarks.py](tools/landmarks.py)。切勿从第三方来源加载不明模型。

Git 仅包含源码、依赖清单、级联数据和小型授权样片。转换工具只接受下方固定版本的 XML 和 BIN，校验 SHA-256 后再解析。无法自动下载时请创建 .cache 目录手动放入原文件，然后重新执行转换与构建。

| 内容 | 获取方式 | 放置位置 |
| --- | --- | --- |
| [RTMDet-Ins-tiny XML](https://huggingface.co/OpenVINO/rtmdet_inst_tiny-fp16-ov/resolve/9e258e17e93bda7ff0373d24bc514dbe53582c3f/rtmdet_inst_tiny.xml) | 转换脚本自动下载，约 0.7 MB | .cache/rtmdet_inst_tiny.xml |
| [RTMDet-Ins-tiny BIN](https://huggingface.co/OpenVINO/rtmdet_inst_tiny-fp16-ov/resolve/9e258e17e93bda7ff0373d24bc514dbe53582c3f/rtmdet_inst_tiny.bin) | 转换脚本自动下载，约 12 MB | .cache/rtmdet_inst_tiny.bin |
| [ONNX Runtime Web 1.22.0](https://www.npmjs.com/package/onnxruntime-web/v/1.22.0) 和 [gifenc 1.0.3](https://www.npmjs.com/package/gifenc/v/1.0.3) | npm ci 按 package-lock.json 校验安装，构建只复制选用的运行文件 | node_modules → dist |
| [OpenCV 猫脸级联](https://github.com/opencv/opencv/blob/4.x/data/haarcascades/haarcascade_frontalcatface.xml) | 已随仓库提供，转换脚本生成 JSON | tools/cat.xml → public/cat.json |
| [Python 转换依赖](requirements.txt) | pip 安装，仅构建期使用 | .venv |

```text
b431b449dc937d5df708018a958d7b7c351c26b9fc9e3f56304494648d59bdd5  rtmdet_inst_tiny.xml
ab16efd29dd8ef0b24bf730c1c926a7fdead0f190abbed721d4d97b73c59904e  rtmdet_inst_tiny.bin
```

## 项目文件结构

```text
FramePaw/
├── src/
│   ├── index.html、style.css     单页界面、移动布局
│   ├── app.js                    选段、视频取帧、资源释放
│   ├── cutie.js                  可选的浏览器视频蒙版跟踪线程
│   ├── infer.js                  Web Worker、实例分割、弱目标复检
│   ├── landmarks.js、signals.js  关键点与眼耳口局部变化
│   ├── temporal.js、engine.js     运动对齐、面积控制和精细模式入口
│   ├── highlights.js             双宠互动、动作推荐
│   ├── foreground.js、matte.js   人物重叠处理和蒙版边缘
│   ├── continuity.js、occlusion.js、interaction.js、apng.js
│   ├── face.js                   正面猫脸级联
│   ├── tracks.js                 外观特征、匹配、同框互动和切镜头
│   └── render.js                 蒙版、固定底图、镜头、贴纸和 GIF
├── public/                       演示视频和贴图，构建后含 pet.onnx 与 cat.json
├── tools/
│   ├── hq.mjs、engine.js、local_vos.py、vos_bench.py  本机跟踪和实验
│   ├── masks.py、masks.html       四种蒙版逐帧对比
│   ├── preference.py、preference.html  离线对照与选择导出
│   ├── landmarks.py、comparison.py  面部模型、开发者对照页
│   ├── convert.py、cat.xml       固定来源、权重转换和猫脸级联
│   ├── pack_cutie.py             压缩模型权重，支持 int8、fp16、mixed
│   ├── export_cutie.py           导出三份可选 ONNX 图
│   ├── build.mjs                 准备静态页面
│   └── serve.mjs                 只读本机服务
├── docs/                         调研、许可、第三方声明
├── tests/                        单元、浏览器、特写和计数测试
├── requirements-vos.txt          可选的本机视频分割依赖
├── requirements.txt              Python 构建依赖
├── package.json、package-lock.json
├── .cache/、.venv/、node_modules/ 仅开发机
└── dist/                         静态站点，标准约 99 MB，含 Cutie 和 WebGPU 约 160 MB
```

## 隐私与网页部署

浏览器的 File、Blob、Canvas、Worker 和临时对象 URL 负责处理。应用不使用 localStorage、sessionStorage、IndexedDB、Cache Storage、Service Worker 或用户历史。完成、出错、取消、清空或离开页面时撤销原片 URL、移除解码源、清空选片和蒙版引用并终止 Worker。成功后仅保留 GIF 用于当页预览与下载。清空或离开时释放成品。应用不会删除原文件、主动下载的副本或旧版本历史。内存回收、系统交换区、浏览器临时文件和扩展行为由设备控制，不能保证底层物理擦除。

线上只部署构建生成的 **dist/**，使用可信 HTTPS 静态托管。不要把仓库根目录、旧版服务、测试目录、.cache 或 jobs 发布出去。静态资源访问仍会使主机看到 IP 等请求信息，应关闭或最小化访问日志，避免统计脚本、第三方 CDN、会话回放和外部字体。模型和 WASM 随站点同源加载。生产站点只开放 GET/HEAD，参考 [serve.mjs](tools/serve.mjs) 中的 CSP 和响应头。WASM 使用 application/wasm，MJS 使用 text/javascript，配置 Cross-Origin-Opener-Policy 为 same-origin、Cross-Origin-Embedder-Policy 为 require-corp 可启用多线程，否则退回单线程。静态部署无需 Node 或 Python。线上首次访问仍需下载静态资源。

## 开发验证

```sh
npm test
# 另开一个终端，保持 npm start 运行，需本机已安装 Chrome
npm run e2e
node tests/focus.mjs
node tests/bench.mjs
```

测试脚本使用 Playwright Core 和本机 Chrome，仅把授权样片的测试结果保存至 .cache。正式站点无此行为。详见[对比结果和局限](docs/research.md)。代码按 [Apache 2.0](LICENSE) 发布，权重、样片和第三方代码分别遵守[各自许可](docs/NOTICE.txt)。
