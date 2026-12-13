# 从宠物动作到聊天贴纸

2026-12-14 · FramePaw Web 4

## 如何保留个体特征

| 参考实现 | 采用的设计 | 当前能力边界 |
| --- | --- | --- |
| [MMDetection 的 RTMDet-Ins 检测头](https://github.com/open-mmlab/mmdetection/blob/main/mmdet/models/dense_heads/rtmdet_ins_head.py) 和 [OpenVINO 模型](https://huggingface.co/OpenVINO/rtmdet_inst_tiny-fp16-ov) | 将骨干和多尺度预测头转换为 ONNX，在 Worker 中还原动态卷积蒙版。每个实例有自己的轮廓。对低置信画面做镜像及对比度复检，将候选投回原坐标后再比重叠 | 模型含猫、狗、鸟等 10 类动物。人只用于遮挡处理和背景排除。原始输入改为 512，不能把上游 640 的公开分数当成本版实测 |
| [Wildlife-tools](https://github.com/WildlifeDatasets/wildlife-tools) 的[相似度实现](https://github.com/WildlifeDatasets/wildlife-tools/blob/main/wildlife_tools/similarity/cosine.py) | 分开表示个体特征与跨帧匹配。只取实例内部像素。四个空间分区各统计 12 个亮度及色温桶，用归一化直方图交集比较；另提取主色，用在界面色条上 | 没有加载 MegaDescriptor 或存储动物图库。相似毛色、光照突然变化和长期遮挡可能产生错误匹配。仅在当前片段分配临时编号 |
| [ByteTrack](https://github.com/FoundationVision/ByteTrack/blob/main/yolox/tracker/byte_tracker.py) | 高分候选优先，低分候选补回旧轨迹。按颜色、重叠率、中心位移和短期速度匹配，限制同帧一对一，再对物种投票。降权疑似尾巴的小碎片 | 使用贪心关联和短期速度，没有完整移植卡尔曼滤波或匈牙利算法。镜头切换后重新编号。编号颜色对应轨迹，旁边小色条表示毛色 |
| [OpenCV 猫脸级联](https://github.com/opencv/opencv/blob/4.x/data/haarcascades/haarcascade_frontalcatface.xml) 和 [CatFLW](https://github.com/martvelge/CatFLW) | 读取开源级联数据，使用积分图与图像金字塔定位正面猫脸。手动点按可指定脸在躯干中的相对位置 | 未训练 48 关键点模型。侧脸、强俯视、狗脸主要靠用户点选。没有推断动物心理状态 |
| [MediaPipe AutoFlip 的镜头策略](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/examples/desktop/autoflip/quality/scene_camera_motion_analyzer.cc) | 单宠有可信脸部时用平滑中心、缓慢缩放与小幅移动死区。双宠采用整段活动范围并集。宠物相互靠近、动作变化、脸部可见度与清晰度参与选段排序 | 同框或静止背景锁机位。主体会保留自己的移动和远近变化。特写为原片重新构图，只显示素材中出现过的角度 |
| [LivePortrait 动物动画流程](https://github.com/KlingAIResearch/LivePortrait/blob/main/src/live_portrait_pipeline_animal.py) | 借鉴外观与时间动作分开处理的思路。保留真实动作，特效只改变前景画风。预览每秒 4 次分析并插值显示位置，导出逐帧分割 | 未加载生成式角色驱动模型，没有凭空重建正面、隐藏花纹或补动作 |
| [GIPHY 贴纸建议](https://support.giphy.com/hc/en-us/articles/360019683472-Sticker-Best-Practices) 与 [gifenc](https://github.com/mattdesl/gifenc/blob/main/src/index.js) | 透明底、短视频、无限循环、可选往返和短字幕。白边仅沿宠物，原色模式可以取消。共享调色板和背景清除策略减少闪烁 | 当前输出 GIF。各聊天平台的体积、格式与提审限制仍需另行核对 |

上述文献提供设计参考。实际模型和组件见 [NOTICE](NOTICE.txt)。

## 取景与静止背景

1. 以 4 Hz 找候选。缩略图突变时重启轨迹，连续的宠物画面按约 3.5 秒拆段。对同框的每一对目标，用中心距离除以平均宽高，并比较上一帧到当前帧的变化，给靠近和接触片段加分。靠近只是几何提示。
2. 默认透明贴纸。静止原景最多取 9 张，拿掉检测到的动物与人物后统计有效颜色，再扩散邻域颜色填补空洞，模糊生成单张底图。固定取景，逐帧只叠宠物。人的位置不决定取景。遮挡宠物的手、未识别的人影和相机大幅移动仍可能引起残留。对隐私敏感时优先透明或纯色，发送前检查每帧。
3. 导出使用原始视频重新取样。低差异边缘做轻微时序平滑。单帧漏检时试用前后共同轨迹，连续遮挡可能丢帧。帧率高于视频本身时没有光流补帧。所有帧相同会提示。

## 本机复测

Windows x64、Chrome 无界面模式、CPU WASM。按每秒 4 个时间点比较旧版 NanoDet 输出与新版整条管线。只检查屏幕上的数量和标签，不对蒙版精度打分。两条固定样片参与过调参，结果不代表真实泛化准确率。

| 素材 | 采样 | Q3 数量与物种都正确 | Web 4 轨迹投票后数量与物种都正确 |
|---|---:|---:|---:|
| 单猫 2.5 秒 | 10 | 9 | 10 |
| 分屏双猫 3 秒 | 12 | 4 | 12 |

另外用过去项目的四张真实双猫低分辨率参考帧做初测，初版只有 1 张产生两个实例。随后用同一组图片调试镜像复检，3 张产生两个实例。其中一张识别成两只狗，一张只识别到一只猫，一张显示两个物种未定的宠物，一张正确标出两只猫。这是开发集复测，未证明重叠追踪准确率。参考图没有进仓库。

| 本机端到端测试 | 分析 | 从导入到输出 | 结果 |
|---|---:|---:|---|
| 单猫、透明、白边、字幕 | 2.19 s | 4.62 s | 360 px，8 fps，20 个不同画面，约 480 KiB |
| 双猫、静止原景、白边、字幕 | 2.71 s | 5.78 s | 360 px，8 fps，24 个不同画面，约 875 KiB |
| 390 px 移动布局、点按特写、像素、往返 | — | — | 1.5 秒选区，12 fps，去重首尾后 34 帧 |

时间包含浏览器测试脚本的等待和页面操作。两组 GIF 用浏览器解码后逐帧比较哈希，同时验证透明角点或固定角点。另有单元测试覆盖交叉、低分续接、移动人物排除、同帧一对一及切镜头。浏览器测试验证取消、清空、撤销输出链接、无持久存储和外部请求。测试只使用公开样片，测试程序主动下载 GIF 到开发机 .cache，普通用户操作没有这步。

下一轮应另采带标注的同画面互动片段，分开统计遮挡前后 ID 跳变、眼睛与嘴部可见帧占比、漏检及手部误入。针对相似毛色，优先评估端侧轻量外观向量，继续限制在页面生命周期内。
