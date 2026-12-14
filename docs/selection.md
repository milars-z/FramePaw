# Web 5.1 选段实验

## 这轮具体改动

- 继续使用 Web 5 的分割、动物姿态和猫脸模型。分析仍为每秒 4 次，必要时插看两次检测之间的原视频帧。每张缩略图取自距峰值最近的分析帧，点击后主画面定位到实际推荐时刻。缩略图随原片释放。
- 对同一目标比较前一帧、当前帧和后一帧的眼、耳、嘴局部信号。短时变化后恢复会加分。歪头依据同一模型的双眼连线角度和尺度，需要两个先前样本以及一个后续样本确认。镜头旋转、侧脸和模型定位不稳仍可能误导判断。
- 比较同一对目标前后各半秒的距离，按同一尺度归一化。五个位置至少有三个双目标观测，片段中该对目标共同被检测到的采样比例至少 43%，才能作为互动候选。界面显示的是该比例。宠物靠近、分开、鼻尖或前爪接近及相对位移均参与评分。这些信号无法确认真实接触。
- 默认保留第一名，再适度降低重复类型的分数。强度至少达到综合最高分 65% 的类型有两类及以上时，才显示偏好菜单。偏好只在本次视频内生效，按 1.55 倍调整相应类型。没有服务器学习或默认记忆。时间轴不变，导出替换离峰值最近的一次采样，手选区间仍然等间隔。极快动作仍可能落在分析采样间隙中。
- 缺少所选目标、相邻采样面积变化超过 1.7 倍、宠物相距较远时，提示小窗方案。检测到人物范围重叠优先提示检查。原景可能包含人物和周边物体，只有主动切换才保留。宠物分类低分或前后不稳定时用通用编号。

## 对照记录

3 个新来源固定取前 12 秒。2 个旧样本复用上轮前 20 秒。均为静音 854 宽、24 fps 输入。未按内容手挑片段。Web 5.0 基线为 7319924，Web 5.1 首轮运行后针对合成测试暴露的歪头误判增加核验，补充分类及风险提示。再跑第二候选并核对前两名时间、理由和覆盖率一致。回归与复跑均不计作新的盲测。

| 原片及授权 | 5.0 首选秒 | 5.1 首选秒 | 5.1 备选秒 | 首轮总用时 | 观察 |
|---|---|---|---|---|---|
| [盘中的猫](https://commons.wikimedia.org/wiki/File:A_male_cat_grooms_a_female_kitten_2021-08-25_August_25.webm) · Wiki Taro · CC0 | 8.79–11.54 | 8.79–11.54 | 2.01–4.26 | 35.5 s | 贴得很近，透明版偶尔漏掉下方的猫。建议小窗。 |
| [Finchen 与 Lotti](https://commons.wikimedia.org/wiki/File:Finchen%2BLotti_playing_01_%281%29_ies.webm) · Frank Vincentz · CC BY-SA 3.0 | 0–2.25 | 0–2.25 | 6.01–8.26 | 25.6 s | 两只猫能看到，透明版丢掉中间玩具。 |
| [幼犬](https://commons.wikimedia.org/wiki/File:Puppiesplaying-tokyoarea-jan7-2020.webm) · Nesnad · CC BY 4.0 | 0–2.75 | 6.25–8.50 | 1.79–4.54 | 45.0 s | 新首选两只同框。窝垫进出蒙版，备用方案保留原景。 |
| [猫和幼猫](https://commons.wikimedia.org/wiki/File:Cat_and_kittens.webm) · Catfan · CC BY-SA 3.0 | 5.51–7.76 | 5.51–7.76 | 0.26–2.51 | 36.2 s | 仍然选择单猫仰头，有人脚残留。 |
| [虎斑猫](https://commons.wikimedia.org/wiki/File:Catblinking-tokyo-area-2018-4-9.webm) · Nesnad · CC BY-SA 4.0 | 1.01–3.26 | 1.01–3.26 | 6.00–8.25 | 20.9 s | 推荐位置有眯眼动作。嘴部变化标签需人工确认。 |

耗时为本机 Chrome 从加载到成品预览的一次记录，含推理、测试截图和编码。存在并行任务，不用来推算速度提升。默认白边透明 GIF，360 px，12 fps。旧版 5 份、新版首选和备选各 5 份、同一首选的互动小窗 3 份。逐帧解码均有 27 或 33 个不同画面，没有全透明帧。轮廓错误仍可能存在。没有人类打分数据，无法估算表情包偏好命中率。

## 如何重复

按 README 构建并启动本地网页。准备好 FFmpeg 和本机 Chrome。输入文件依次为表中五段，前 12 秒的新片分别命名为 .cache/newtest/1.mp4、3.mp4、2.mp4，两组回归使用 .cache/films/puppies.mp4、family-first.mp4。新片可用 ffmpeg -i input.webm -t 12 -an -vf "scale=854:-2,fps=24" -pix_fmt yuv420p output.mp4 转码。使用同一批文件。旧版测试使用 5.0 的静态服务，新版使用 5.1。以下路径针对 Windows 便携版。各次运行会覆盖对应测试子目录。

```powershell
$clips = @('.cache/newtest/1.mp4','.cache/newtest/3.mp4','.cache/films/puppies.mp4','.cache/films/family-first.mp4','.cache/newtest/2.mp4')
$env:FRAMEPAW_URL = 'http://127.0.0.1:8768/'
$env:BENCH_DIR = 'before51'
node tests/blind.mjs $clips[0..3]
$env:BENCH_DIR = 'beforeblink'
node tests/blind.mjs $clips[4]
$env:FRAMEPAW_URL = 'http://127.0.0.1:8769/'
$env:BENCH_DIR = 'after51'
node tests/blind.mjs @clips
$env:BENCH_DIR = 'alternate51'
$env:BENCH_PICK = '2'
node tests/blind.mjs @clips
$env:BENCH_PICK = '1'
$env:BENCH_DIR = 'scene51'
$env:BENCH_MODE = 'framed'
node tests/blind.mjs $clips[0..2]
$env:BENCH_MODE = $null
python tools/preference.py
node tests/gallery.mjs
node tests/priority.mjs
```

对照页位于 .cache/compare51/index.html。网页按组随机排列 5.1 首选与备选，点选后揭晓。打开旧版、小窗或主动查看排名后再选择会标记 revealedBeforeChoice。刷新会清空选择。下载的 JSON 只有样本编号、候选来源、动作标签、时刻和选择，不含媒体、设备标识。以后收集偏好时，应单列揭晓前的首选、备选、相同、都不愿发，避免把跳过样本当负例。样本文件及用户选择均不随代码上传。
