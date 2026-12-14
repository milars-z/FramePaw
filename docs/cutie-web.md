# Web 5.3 · 浏览器里的 Cutie

## 怎么用

Windows x64 便携版完整解压后双击「启动帧爪.cmd」，在 http://127.0.0.1:8773/ 导入视频。选中「仅宠物」，勾选「Cutie 精细抠图」，生成并确认结果页显示「Cutie 精细抠图 N 帧」。建议先用桌面 Chrome、2–3 秒选段、12 fps。预览仍展示快速检测的彩色蒙版，Cutie 只在生成时运行。建议选首帧主体完整、同一镜头的片段。互动小窗和场景交互不启用此选项。

## 静态发布

只部署 dist 里的文件，整个站点约 242 MB，支持子目录。使用 HTTPS，在同一个源提供 JS、MJS、WASM、ONNX 和样片。响应头见 [本地服务](../tools/serve.mjs)，WASM 要用 application/wasm，MJS 用 text/javascript。COOP 设为 same-origin，COEP 设为 require-corp 可用至多四个线程，缺少隔离时退为单线程。参见 [ONNX Runtime Web 部署说明](https://onnxruntime.ai/docs/tutorials/web/deploy.html)。

三个可选图共 143,113,611 字节，约 136.5 MiB，最大一个约 69 MB。先检查托管平台的单文件限制。勾选后开始导出才请求它们。便携版从本机读取，服务使用 no-store，每次重新导出可能再次读取。公网部署可给带版本号的模型目录设静态缓存，更新时同时替换模型、脚本与 features.js。页面只请求同源静态资源。视频由浏览器在本地解码，无推理 API 或上传路由。完成、取消或离开时应用释放输入和工作线程，成品留在标签页供下载。浏览器、系统临时缓存和站点访问日志需单独考虑。

## 从源码准备可选图

先按 [README](../README.md) 完成标准构建。以下命令在项目根目录、已装好 Git 和 Python 3.13 的 PowerShell 中执行。已有 [5.2 的 Cutie 环境和权重](temporal.md) 时可复用，并补装 onnx。Git 不含模型大文件。

```powershell
python -m venv .vos
$py = (Resolve-Path .vos/Scripts/python.exe).Path
& $py -m pip install -r requirements-vos.txt onnx==1.23.2
git clone https://github.com/hkchengrex/Cutie.git .cache/vos/Cutie
git -C .cache/vos/Cutie checkout ec5cdd4cf16f75c73ad785a2f96fb97dbad4125a
curl.exe -fL https://github.com/hkchengrex/Cutie/releases/download/v1.0/cutie-base-mega.pth -o .cache/vos/cutie-ready.pth
& $py tools/export_cutie.py
npm run build
npm start
```

导出前校验权重 SHA-256，导出后逐个检查 ONNX。构建日志应显示 Cutie Web enabled。三个图没有备齐时构建标准版并隐藏开关。浏览器运行不需要 Python。代码来源及 MIT 许可见 [Cutie](https://github.com/hkchengrex/Cutie) 和 [许可原文](cutie-license.txt)。发布和商业使用前请另行核实模型权重、素材及其他依赖的可用范围。

## 实现和边界

- [导出脚本](../tools/export_cutie.py) 复用本机模型加载器，把 Cutie Base Mega 拆为图像编码、写入记忆、读取与解码三个 ONNX 图。固定输入 384 × 384，按比例补边。整数倍面积下采样改用等价平均池化。记忆长度可变。
- [工作线程](../src/cutie.js) 在 WASM 中逐帧运行。首帧将检测结果转成互斥的种子蒙版。最多单独跟踪两个目标，更多目标合并在第二个通道。首帧及之后每五帧写入一次，保留首帧与最近四次写入，累加目标摘要。切镜头或出现新的所选目标时重新初始化。
- [导出流程](../src/app.js) 在检测和取景后释放检测线程，再依次传入视频帧，用 Cutie 前景替换标准蒙版。与标准模式共用白边、颜色、取景与编码。若初始化失败、模型报错或前景全空，丢弃本次精细渲染结果并按标准模式重新绘制整段，结果页注明。极低内存环境可能直接关闭标签页。
- 与 Python 版相比，输入分辨率、补边和记忆上限有变化。首帧认错、快速转身、同色重叠和宠物离画都可能导致跟踪偏移。轮廓稳定也可能保留了不该出现的物体。请在下载前检查。

## 三组回归测试

本机桌面 Chrome，沿用 [5.2 的公开样片及授权](selection.md)，同源文件哈希、同起止时刻、360 px、12 fps、相同逐帧时长。下表记录相邻帧不透明面积的最大相对变化，分母为前帧面积，不含循环接缝。耗时为两轮各一次的完整网页测试，从打开页面到导出结果，包括整段分析和自动操作开销。样片在本机读取，公网下载耗时另计。

| 样片 | 帧数 | 5.2 标准 | 本机 Python Cutie | 网页 Cutie | 标准 / 网页 Cutie 耗时 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 幼犬和窝垫 | 27 | 10.4% | 5.0% | 5.1% | 44.9 / 50.8 秒 |
| 猫咪挤成一团 | 33 | 9.8% | 1.7% | 1.5% | 35.8 / 43.8 秒 |
| 虎斑猫眯眼 | 27 | 1.5% | 1.1% | 1.2% | 22.6 / 33.0 秒 |

三例均未触发回退，不能据此保证其他视频无闪烁。普通模式适合已稳定的近景。两只宠物重叠、窝垫被误抠时更值得尝试 Cutie。便携包的「对照/index.html」支持同步滑块、GIF 和原片回放。

启动服务后，另开终端，用 node tests/cutie.mjs 检查取消、故障回退、正常推理与释放。默认服务端口 8768，便携版需将 FRAMEPAW_URL 设为 http://127.0.0.1:8773/ 。下列复测步骤依赖 [5.2 测试缓存](temporal.md)，开发测试会落盘，仅用授权素材。

```powershell
$env:BENCH_DIR='web53'
$env:BENCH_CUTIE='1'
node tests/blind.mjs .cache/compare51/3/video.mp4 .cache/compare51/1/video.mp4 .cache/compare51/5/video.mp4
python tools/masks.py --cutie-web
node tests/masks.mjs
```
