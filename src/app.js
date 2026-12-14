import { cutieAvailable, cutieMiB } from './features.js'
import { trackLocal } from './engine.js'
import { stabilize, holdIndex } from './temporal.js'
import { maskRisk } from './foreground.js'
import { sceneInteraction } from './interaction.js'
import { encodeAPNG } from './apng.js'
import { track, nearest, color, match, preview } from './tracks.js'
import { highlights, refineMidframe, sampleTimes } from './highlights.js'
import { recoverShortGaps } from './continuity.js'
import { scanOcclusion, chooseOcclusionPlan } from './occlusion.js'
import { overlay, camera, capture, captureOcclusionGrid, background, paint, encode } from './render.js'
const $ = (id) => document.getElementById(id),
  video = $('video'),
  mask = $('mask'),
  ctx = mask.getContext('2d')
const text = (id, value) => ($(id).textContent = value)
let worker,
  source,
  output,
  frames = [],
  ids = new Set(),
  pin = null,
  style = 'sticker',
  loop = false,
  token = 0,
  rejectPending
function screen(id) {
  for (const key of ['start', 'busy', 'editor', 'result']) $(key).hidden = key !== id
  $('clear').hidden = id === 'start' || id === 'busy'
  $('error').hidden = true
  window.scrollTo(0, 0)
}
function progress(value, msg) {
  document.querySelector('progress').value = value
  text('message', msg)
}
function release() {
  token++
  loop = false
  rejectPending?.(new Error('已取消'))
  rejectPending = null
  worker?.terminate()
  worker = null
  video.pause()
  video.removeAttribute('src')
  video.load()
  if (source) URL.revokeObjectURL(source)
  source = null
  frames = []
  pin = null
  ids.clear()
  mask.width = 1
  mask.height = 1
  for (const k of ['targets', 'clips', 'hint', 'clock', 'duration', 'reason']) $(k).replaceChildren()
  $('points').checked = false
  $('risk').hidden = true
  text('warning', '')
  $('priority').value = 'auto'
  $('priority').hidden = true
  $('hold').disabled = true
  for (const k of ['file', 'caption', 'from', 'to']) $(k).value = ''
  $('seek').value = 0
}
text('modelSize', cutieMiB)
function fineOption() {
  $('fine').hidden = !cutieAvailable || !!trackLocal || $('mode').value !== 'pet'
}
fineOption()
function clear() {
  release()
  document.querySelector('details').open = false
  $('view').value = 'auto'
  $('occlusion').value = 'avoid'
  $('mode').value = 'pet'
  $('cutie').checked = false
  fineOption()
  $('format').value = 'auto'
  $('occlusion').disabled = false
  $('bg').value = 'clear'
  $('sensitive').checked = false
  $('hold').checked = false
  if (output) URL.revokeObjectURL(output)
  output = null
  delete $('save').dataset.begin
  delete $('save').dataset.finish
  $('gif').removeAttribute('src')
  $('save').removeAttribute('href')
  text('summary', '')
  screen('start')
}
for (const key of ['cancel', 'clear', 'again', 'home']) $(key).onclick = clear
window.addEventListener('pagehide', clear)
function check(n) {
  if (n !== token) throw Error('已取消')
}
function fail(e) {
  clear()
  $('error').hidden = false
  text('error', e.message || '处理出现错误，请尝试短片。')
}
function media(event, n, action) {
  return new Promise((resolve, reject) => {
    check(n)
    const cleanup = () => {
      clearTimeout(timer)
      video.removeEventListener(event, ok)
      video.removeEventListener('error', bad)
      rejectPending = null
    }
    const ok = () => {
      cleanup()
      resolve()
    }
    const bad = () => {
      cleanup()
      reject(Error('无法解码视频。请试用 H.264 MP4 或 WebM。'))
    }
    const timer = setTimeout(bad, 18000)
    rejectPending = bad
    video.addEventListener(event, ok)
    video.addEventListener('error', bad)
    action()
  })
}
async function seek(t, n) {
  check(n)
  if (Math.abs(video.currentTime - t) < 0.00001 && !video.seeking && video.readyState >= 2) return
  await media('seeked', n, () => (video.currentTime = t))
}
async function detect(t, n, face) {
  await seek(t, n)
  check(n)
  const bitmap = await createImageBitmap(video)
  if (n !== token) {
    bitmap.close()
    throw Error('已取消')
  }
  return new Promise((resolve, reject) => {
    rejectPending = reject
    worker.onerror = (e) => reject(Error(e.message || '浏览器推理失败，请检查本地依赖。'))
    worker.onmessage = (e) => {
      rejectPending = null
      if (e.data.error)
        reject(
          Error('模型未就绪。请检查部署文件或浏览器的 WebAssembly 支持。' + e.data.error.slice(0, 110)),
        )
      else resolve({ ...e.data, t })
    }
    worker.postMessage({ bitmap, face }, [bitmap])
  })
}
async function open(input) {
  clear()
  const n = token
  screen('busy')
  text('action', '正在找表情和互动')
  progress(0, '在浏览器内准备模型…')
  try {
    const blob = typeof input === 'string' ? await (await fetch('./' + input + '.mp4')).blob() : input
    check(n)
    if (blob.size > 300 * 1024 ** 2) throw Error('请选择 300 MB 以内的视频。')
    source = URL.createObjectURL(blob)
    $('file').value = ''
    await media('loadeddata', n, () => (video.src = source))
    const d = video.duration
    if (!isFinite(d) || d < 0.4 || d > 180) throw Error('请选择 0.4–180 秒的短片。')
    worker = new Worker('./infer.js', { type: 'module' })
    const count = Math.ceil(d * 4)
    for (let i = 0; i < count; i++) {
      const prev = frames.at(-1)
      let mid
      if (prev?.objects.some((d) => d.signal)) {
        await seek(i / 4 - 0.125, n)
        check(n)
        mid = capture(video, prev.frame).getImageData(0, 0, 512, 512).data
      }
      const f = await detect(i / 4, n, true)
      check(n)
      if (mid) refineMidframe(prev, f, mid)
      frames.push(f)
      progress((i + 1) / count, '查找动作　' + (i + 1) + ' / ' + count + '　·　原片留在此标签页')
    }
    const { w, h } = frames[0].frame
    mask.width = w
    mask.height = h
    $('screen').style.width = 'min(100%, ' + Math.round((394 * w) / h) + 'px)'
    $('screen').style.aspectRatio = video.videoWidth + '/' + video.videoHeight
    $('seek').max = d
    for (const k of ['from', 'to']) $(k).max = d
    screen('editor')
    analyse()
  } catch (e) {
    if (n === token) fail(e)
  }
}
$('drop').onclick = () => $('file').click()
$('file').onchange = (e) => {
  if (e.target.files[0]) open(e.target.files[0])
}
$('drop').ondragover = (e) => {
  e.preventDefault()
  $('drop').classList.add('drag')
}
$('drop').ondragleave = () => $('drop').classList.remove('drag')
$('drop').ondrop = (e) => {
  e.preventDefault()
  $('drop').classList.remove('drag')
  if (e.dataTransfer.files[0]) open(e.dataTransfer.files[0])
}
for (const b of document.querySelectorAll('[data-demo]')) b.onclick = () => open(b.dataset.demo)
const from = () => Number($('from').value),
  to = () => Number($('to').value)
function segment() {
  return frames.filter((f) => f.t >= from() - 0.12 && f.t < to())
}
function analyse() {
  for (const f of frames)
    for (const d of f.objects) {
      delete d.track
      delete d.vx
      delete d.vy
    }
  let count = track(frames, $('sensitive').checked ? 0.145 : 0.3)
  if (!count && !$('sensitive').checked) {
    $('sensitive').checked = true
    return analyse()
  }
  $('priority').value = 'auto'
  recommend()
}
$('priority').onchange = () => {
  pause()
  recommend()
}
function recommend() {
  const { top, rest, options = [] } = highlights(frames, video.duration, $('priority').value)
  $('priority').hidden = options.length < 2
  for (const opt of $('priority').options)
    opt.hidden = opt.value !== 'auto' && !options.includes(opt.value)
  const cuts = [...top, ...rest]
  $('clips').replaceChildren()
  $('reason').replaceChildren()
  if (!cuts.length) {
    $('from').value = '0'
    $('to').value = '0'
    targets()
    text('hint', '没有找到足够长的连续动作。可在更多设置中手动选择片段。')
    return
  }
  const more = document.createElement('details')
  const summary = document.createElement('summary')
  summary.textContent = '查看完整动作（' + rest.length + '）'
  more.append(summary)
  cuts.forEach((c, i) => {
    const b = document.createElement('button')
    b.dataset.start = c.start.toFixed(2)
    b.dataset.end = c.end.toFixed(2)
    b.dataset.peak = c.peak.toFixed(3)
    b.dataset.label = c.reason || '完整动作'
    b.textContent =
      (i === 0 ? '★ ' : '') +
      (c.reason || (c.close ? '靠近' : c.multi ? '同框' : c.faces ? '神态' : '动作')) +
      '　' +
      c.start.toFixed(1) +
      '–' +
      c.end.toFixed(1) +
      's'
    if (i < top.length) {
      b.dataset.kind = c.kind
      b.dataset.coverage = c.coverage.toFixed(3)
      const preview = nearest(frames, c.peak).preview
      const canvas = document.createElement('canvas')
      canvas.width = preview.width
      canvas.height = preview.height
      canvas.getContext('2d').putImageData(preview, 0, 0)
      const label = document.createElement('b')
      label.textContent = (i === 0 ? '★ ' : '') + c.reason
      const times = document.createElement('small')
      times.textContent = c.start.toFixed(1) + '–' + c.end.toFixed(1) + 's'
      b.replaceChildren(canvas, label, times)
    }
    b.onclick = () => {
      pause()
      $('from').value = c.start.toFixed(2)
      $('to').value = c.end.toFixed(2)
      for (const el of $('clips').querySelectorAll('button')) el.classList.toggle('on', el === b)
      const explain = [b.dataset.label]
      if (c.kind === 'pair') explain.push('同框 ' + Math.round(100 * c.coverage) + '%')
      text(
        'reason',
        (i === 0 ? '首选' : '选段') + ' · ' + c.peak.toFixed(2) + ' 秒　' + explain.join('、'),
      )
      $('hold').disabled = !c.kind
      video.currentTime = c.peak
      targets()
    }
    if (i < top.length) $('clips').append(b)
    else more.append(b)
  })
  if (rest.length) $('clips').append(more)
  $('clips').querySelector('button').click()
}
$('sensitive').onchange = analyse
function targets() {
  const all = segment().flatMap((f) => f.pets),
    counts = new Map()
  for (const a of all) counts.set(a.track, (counts.get(a.track) || 0) + 1)
  ids = new Set(
    all.filter((a) => counts.get(a.track) > 1 || a.score > 0.5 || all.length === 1).map((a) => a.track),
  )
  if (!ids.size && all.length) ids.add(all[0].track)
  pin = null
  $('targets').replaceChildren()
  for (const id of [...counts.keys()].sort((a, b) => a - b)) {
    const a = all.filter((d) => d.track === id).sort((a, b) => b.score - a.score)[0]
    const b = document.createElement('button')
    b.style.setProperty('--c', color(id))
    // Unstable cat/dog labels are especially common for young animals.
    const seen = all.filter((d) => d.track === id)
    const reliable = a.score >= 0.7 && seen.filter((d) => d.kind === a.kind).length >= 0.8 * seen.length
    b.append(document.createElement('i'), (reliable ? a.label : '宠物') + ' ' + id)
    const coat = document.createElement('span')
    coat.className = 'coat'
    coat.setAttribute('aria-label', '蒙版内主色')
    for (const rgb of a.palette.slice(0, 3)) {
      const swatch = document.createElement('span')
      swatch.style.backgroundColor = 'rgb(' + rgb.join(',') + ')'
      coat.append(swatch)
    }
    b.append(coat)
    b.dataset.id = id
    b.title = '选择或取消这只宠物'
    b.onclick = () => {
      if (ids.has(id)) ids.delete(id)
      else ids.add(id)
      pin = null
      update()
    }
    $('targets').append(b)
  }
  update()
}
function update() {
  const d = to() - from()
  text('duration', d.toFixed(2) + ' 秒')
  $('make').disabled =
    !ids.size ||
    d < 0.3999 ||
    d > 10 ||
    from() < 0 ||
    to() > video.duration + 0.005 ||
    !Number.isFinite(d)
  for (const b of $('targets').children) {
    b.classList.toggle('on', ids.has(+b.dataset.id))
    b.setAttribute('aria-pressed', ids.has(+b.dataset.id))
  }
  const selected = segment()
    .flatMap((f) => f.pets)
    .filter((a) => ids.has(a.track))
  const hasFace = selected.some((a) => a.face)
  const multi = ids.size > 1,
    still = $('bg').value === 'still'
  const framed = $('mode').value === 'framed'
  $('view').disabled = multi || still || framed
  $('bg').disabled = framed
  const risk = $('mode').value === 'pet' ? maskRisk(segment(), ids) : ''
  $('risk').hidden = !risk
  $('useScene').hidden = risk === 'person'
  const messages = {
    person: '人物可能与宠物重叠，请检查贴纸里是否残留手脚或人影。',
    gap: '部分帧没能认全选中的宠物。',
    edge: '轮廓大小突变，抠图边缘可能闪动。',
    space: '宠物相隔较远，抠图可能漏掉中间的玩具。',
  }
  text('warning', !risk ? '' : messages[risk] + (risk === 'person' ? '' : '小窗会保留局部背景和人物。'))
  text(
    'hint',
    !ids.size
      ? '请点选一个目标。漏检时请试试更多设置中的灵敏识别。'
      : d > 10 || d < 0.3999
        ? '请在更多设置中选择 0.4–10 秒。'
        : framed
          ? '固定取景，保留窗口里的所有画面，包括人物和未选中的宠物。请先检查隐私。'
          : still
            ? '背景只计算一次。静止原景会模糊填补被挡住的位置，仍可能留下人影。'
            : multi
              ? '固定机位保留相对位置。点彩色标签可单选，点脸部可设特写。'
              : pin
                ? '已手动指定脸部位置。切换镜头可取消。'
                : hasFace
                  ? '已定位面部。点脸可以指定特写位置。'
                  : '点宠物脸部设置特写中心，或保留完整动作。',
  )
  draw()
}
function draw() {
  if (!frames.length || $('editor').hidden) return
  const t = video.currentTime
  $('seek').value = t
  text('clock', t.toFixed(2) + 's')
  ctx.clearRect(0, 0, mask.width, mask.height)
  const current = preview(frames, t)
  if ($('show').checked) overlay(ctx, current, ids)
  if ($('points').checked) {
    for (const a of current.pets) {
      if (!ids.has(a.track)) continue
      const p = a.signal?.points
      if (!p) continue
      for (const [point, fill] of [
        [p.l, '#69f7cf'],
        [p.r, '#69f7cf'],
        [p.mouth, '#ff8195'],
        ...p.ears.map((e) => [e, '#ffdc59']),
      ]) {
        if (!point) continue
        ctx.beginPath()
        ctx.arc(
          point.x - current.frame.x + (a.dx || 0),
          point.y - current.frame.y + (a.dy || 0),
          3.2,
          0,
          2 * Math.PI,
        )
        ctx.fillStyle = fill
        ctx.strokeStyle = '#302937'
        ctx.lineWidth = 1.3
        ctx.fill()
        ctx.stroke()
      }
    }
  }
}
mask.onclick = (e) => {
  const r = mask.getBoundingClientRect(),
    f = preview(frames, video.currentTime)
  const x = ((e.clientX - r.left) / r.width) * mask.width + f.frame.x,
    y = ((e.clientY - r.top) / r.height) * mask.height + f.frame.y
  const a = f.pets.find((d) => d.mask[((y - (d.dy || 0)) >> 3) * 64 + ((x - (d.dx || 0)) >> 3)] > 105)
  if (!a) return
  ids = new Set([a.track])
  pin = [(x - a.x) / a.w, (y - a.y) / a.h]
  $('view').value = 'face'
  if ($('bg').value === 'still') $('bg').value = 'clear'
  update()
}
function pause() {
  video.pause()
  loop = false
  text('play', '▶ 播放选段')
}
$('play').onclick = () => {
  if (loop) return pause()
  video.currentTime = from()
  loop = true
  text('play', 'Ⅱ 暂停')
  video.play().catch(pause)
  function tick() {
    if (!loop) return
    if (video.currentTime >= to() || video.ended) {
      video.currentTime = from()
      if (video.paused) video.play().catch(pause)
    }
    draw()
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
$('seek').oninput = () => {
  pause()
  video.currentTime = +$('seek').value
}
video.onseeked = draw
$('show').onchange = draw
$('points').onchange = draw
for (const k of ['from', 'to'])
  $(k).onchange = () => {
    pause()
    $('hold').disabled = true
    text('reason', '自选片段')
    for (const b of $('clips').querySelectorAll('button')) b.classList.remove('on')
    video.currentTime = from()
    targets()
  }
$('useScene').onclick = () => {
  $('mode').value = 'framed'
  $('mode').dispatchEvent(new Event('change'))
}
$('mode').onchange = () => {
  fineOption()
  $('occlusion').disabled = $('mode').value !== 'pet'
  update()
}
$('view').onchange = () => {
  pin = null
  update()
}
$('bg').onchange = update
$('q').oninput = () => text('qv', $('q').value)
for (const b of $('styles').children)
  b.onclick = () => {
    style = b.dataset.style
    for (const a of $('styles').children) a.classList.toggle('on', a === b)
  }
function exportFrame(raw, guide, last) {
  const pets = raw.objects.filter((a) => a.kind).map((a) => ({ ...a, t: raw.t, track: null }))
  match(guide.pets, pets, raw.t, 0.29)
  if (last && last.shot === guide.shot)
    match(
      last.selected.filter((a) => !pets.some((b) => b.track === a.track)),
      pets,
      raw.t,
      0.38,
    )
  const selected = pets.filter((a) => ids.has(a.track))
  // Suppress mask chatter only at uncertain edges, never drag trails from a fast move.
  for (const d of selected) {
    const b = last?.selected.find((a) => a.track === d.track)
    if (!b || last.shot !== guide.shot || Math.hypot(d.x - b.x, d.y - b.y) > 13) continue
    d.mask = d.mask.map((v, i) =>
      v > 45 && v < 205 && Math.abs(v - b.mask[i]) < 90 ? 0.76 * v + 0.24 * b.mask[i] : v,
    )
  }
  for (const a of selected) {
    const b = guide.pets.find((b) => b.track === a.track)
    if (!a.face && b?.face)
      a.face = {
        x: a.x + ((b.face.x - b.x) * a.w) / b.w,
        y: a.y + ((b.face.y - b.y) * a.h) / b.h,
        w: (b.face.w * a.w) / b.w,
      }
  }
  return { ...raw, detected: pets, selected, shot: guide.shot }
}
async function preferGPU(count) {
  // Short selections rarely recover shader startup cost. The tested Intel iGPU was slower than WASM.
  if (count < 20 || !navigator.gpu) return false
  try {
    const adapter = await navigator.gpu.requestAdapter()
    return adapter?.info?.vendor === 'nvidia' && !adapter.info.isFallbackAdapter
  } catch {
    return false
  }
}
// Transfer one frame at a time. Do not keep a second video or a clip of full-size masks.
async function propagate(f, seeds, n, useGPU) {
  const bitmap = await createImageBitmap(capture(video, f.frame).canvas)
  if (n !== token) bitmap.close()
  check(n)
  return new Promise((resolve, reject) => {
    rejectPending = reject
    worker.onerror = (e) => reject(Error(e.message || 'Cutie 加载失败'))
    worker.onmessage = ({ data }) => {
      rejectPending = null
      if (data.error) return reject(Error(data.error))
      if (!data.count) {
        data.matte.close()
        return reject(Error('Cutie 未找到前景'))
      }
      resolve(data.matte)
    }
    worker.postMessage({ bitmap, frame: f.frame, seeds, useGPU }, [bitmap])
  })
}
$('make').onclick = async () => {
  pause()
  const n = token,
    opt = {
      style,
      cutie: !$('fine').hidden && $('cutie').checked,
      bg: $('mode').value === 'framed' ? 'clear' : $('bg').value,
      caption: $('caption').value.trim(),
      fps: +$('fps').value,
      size: +$('size').value,
      q: +$('q').value,
      bounce: $('bounce').checked,
      mode: $('mode').value,
      format: $('format').value,
      occlusion: $('mode').value !== 'pet' ? 'keep' : $('occlusion').value,
    }
  const apng = opt.format === 'apng' || (opt.format === 'auto' && opt.mode === 'interaction')
  if (apng) {
    opt.fps = Math.min(opt.fps, 15)
    opt.size = Math.min(opt.size, 360)
  }
  const pick = $('clips').querySelector('button.on')
  const start = from(),
    count = Math.max(2, Math.round((to() - start) * opt.fps)),
    times = sampleTimes(start, to(), count, Number(pick?.dataset.peak)),
    samples = [],
    work = []
  screen('busy')
  text('action', '逐帧保留动作和神态')
  progress(0, '准备蒙版…')
  try {
    for (let i = 0; i < count; i++) {
      const t = times[i],
        guide = nearest(frames, t)
      let raw = guide
      if (Math.abs(t - guide.t) > 0.001) raw = await detect(t, n, false)
      else await seek(t, n)
      check(n)
      const f = exportFrame(raw, guide, work.at(-1))
      if (opt.mode !== 'framed') f.rgb = captureOcclusionGrid(video, f.frame)
      if (trackLocal) f.still = capture(video, f.frame).canvas.toDataURL().split(',')[1]
      work.push(f)
      if (opt.bg === 'still' && i % Math.ceil(count / 9) === 0)
        samples.push({ img: capture(video, f.frame), objects: f.objects })
      progress((0.72 * (i + 1)) / count, '精细抠图　' + (i + 1) + ' / ' + count)
    }
    let adjusted = 0
    if (opt.mode === 'pet') {
      progress(0.72, '对齐相邻帧，检查轮廓突变…')
      await new Promise((resolve) => setTimeout(resolve, 20))
      check(n)
      adjusted = stabilize(work)
      if (trackLocal) {
        await trackLocal(work)
        check(n)
        adjusted = 0
      }
    }
    const plate = samples.length ? background(samples, work[0].frame) : null
    const recovered = recoverShortGaps(work)
    const interaction = opt.mode === 'interaction' ? sceneInteraction(work, ids) : null
    const hits = opt.occlusion === 'keep' ? [] : scanOcclusion(work)
    let plan = chooseOcclusionPlan(work, hits, opt.occlusion)
    // A trim intended to hide an occluder must never discard the picked reaction.
    if (pick && plan.trimmed) {
      const peak = Number(pick.dataset.peak)
      if (peak < plan.frames[0].t || peak > plan.frames.at(-1).t)
        plan = chooseOcclusionPlan(work, hits, 'keep')
    }
    const kept = plan.frames.slice()
    // Never introduce a blank flash at the loop seam if the detector lost all subjects.
    if (opt.mode === 'pet' && opt.occlusion === 'avoid') {
      while (kept.length > 2 && !kept[0].selected.length) kept.shift()
      while (kept.length > 2 && !kept.at(-1).selected.length) kept.pop()
    }
    const repairs = new Map(plan.repairs.map((p) => [work[p.index], p]))
    const occlusionNote =
      kept.length < plan.frames.length
        ? ' · 已去除首尾漏检帧。'
        : plan.trimmed
          ? ' · 已避开片段边缘的疑似遮挡。'
          : plan.repairs.length
            ? ' · 已邻帧修补 ' + plan.repairs.length + ' 帧。'
            : hits.length
              ? ' · 有疑似遮挡未处理，保留了动作。'
              : ''
    let gaps = 0
    for (const f of kept) if (!f.selected.length) gaps++
    if (opt.mode === 'framed') gaps = 0
    if (gaps > kept.length * 0.45)
      throw Error('选中的宠物在这段出镜时间太短。请缩短选段，或尝试灵敏识别。')
    const cams = camera(kept, plate || opt.mode === 'framed' ? 'group' : $('view').value, pin)
    if ($('hold').checked && pick?.dataset.kind) opt.hold = holdIndex(kept, Number(pick.dataset.peak))
    const pixels = []
    let fine = opt.cutie,
      gpu = false,
      fineNote = '',
      tracked = new Set()
    if (fine) {
      worker?.terminate()
      worker = null
      progress(0.72, '正在加载 Cutie，模型约 ' + cutieMiB + ' MiB…')
      gpu = await preferGPU(kept.length)
      check(n)
    }
    for (let i = 0; i < kept.length; i++) {
      const f = kept[i],
        repair = repairs.get(f)
      let patch
      if (repair) {
        await seek(repair.donor.t, n)
        check(n)
        patch = { ...repair, image: capture(video, repair.donor.frame).canvas }
      }
      await seek(f.t, n)
      check(n)
      if (fine) {
        try {
          worker ??= new Worker('./cutie.js', { type: 'module' })
          if (!i || f.shot !== kept[i - 1].shot) tracked.clear()
          const reset = !tracked.size || f.selected.some((d) => !tracked.has(d.track))
          const seeds = reset ? f.selected.map(({ x, y, w, h, mask }) => ({ x, y, w, h, mask })) : null
          if (reset) tracked = new Set(f.selected.map((d) => d.track))
          if (!tracked.size) throw Error('镜头首帧没有目标')
          f.externalMatte = await propagate(f, seeds, n, gpu)
          check(n)
        } catch (e) {
          check(n)
          console.warn('Cutie', e)
          worker?.terminate()
          worker = null
          rejectPending = null
          // Never splice different segmentation methods in the middle of a shot.
          tracked.clear()
          if (gpu) {
            gpu = false
            fineNote = ' · WebGPU 不可用，整段由 CPU 重算。'
          } else {
            fine = false
            fineNote = ' · Cutie 未能完成，整段已改用标准抠图。'
          }
          pixels.length = 0
          i = -1
          progress(0.72, fine ? '切换到 CPU 重新跟踪…' : '切换为标准抠图…')
          continue
        }
      }
      pixels.push(paint(video, f, cams[i], plate, opt, patch))
      if (fine) {
        f.externalMatte.close()
        delete f.externalMatte
      }
      progress(
        0.72 + (0.26 * (i + 1)) / kept.length,
        (fine ? 'Cutie 跟踪　' : '绘制贴纸　') + (i + 1) + ' / ' + kept.length,
      )
    }
    text('action', apng ? '生成透明动态 PNG' : '生成循环 GIF')
    await new Promise((r) => setTimeout(r, 30))
    check(n)
    const result =
      apng && typeof CompressionStream === 'function'
        ? await encodeAPNG(
            pixels,
            opt,
            () => check(n),
            (i, total) => progress(0.98 + (0.02 * i) / total, '编码 ' + i + ' / ' + total),
          )
        : encode(pixels, opt)
    const usePNG = result.blob.type === 'image/png'
    check(n)
    const finish = Math.min(to(), kept.at(-1).t + (to() - start) / count)
    release()
    output = URL.createObjectURL(result.blob)
    $('gif').src = output
    $('save').href = output
    $('save').dataset.begin = kept[0].t.toFixed(3)
    $('save').dataset.finish = finish.toFixed(3)
    $('save').download = usePNG ? 'framepaw.png' : 'framepaw.gif'
    text('save', usePNG ? '下载动态 PNG' : '下载 GIF')
    text(
      'summary',
      result.count +
        ' 帧 · ' +
        opt.size +
        ' px · ' +
        (result.blob.size / 1024).toFixed(0) +
        ' KB' +
        (result.same
          ? ' · 画面无变化，建议换一段动作。'
          : gaps
            ? ' · 有 ' + gaps + ' 帧未检出所选宠物，请检查效果。'
            : recovered
              ? ' · 已补齐短暂漏检 ' + recovered + ' 个目标帧。'
              : '') +
        occlusionNote +
        (fine ? ' · Cutie 精细抠图 ' + kept.length + ' 帧 · ' + (gpu ? 'WebGPU' : 'CPU') : '') +
        fineNote +
        (!fine && adjusted ? ' · 已调整 ' + adjusted + ' 帧突变轮廓。' : '') +
        (opt.hold >= 0 ? ' · 峰值延长 0.12 秒。' : '') +
        (interaction
          ? ' · 场景交互保留 ' +
            interaction.interactions +
            ' 帧遮挡物' +
            (interaction.recovered ? '，续接宠物 ' + interaction.recovered + ' 帧。' : '。')
          : '') +
        (apng && !usePNG ? ' · 此浏览器已改为 GIF。' : ''),
    )
    screen('result')
  } catch (e) {
    if (n === token) fail(e)
  }
}
function info(title, msg) {
  text('infoTitle', title)
  text('infoText', msg)
  $('info').showModal()
}
$('close').onclick = () => $('info').close()
$('privacy').onclick = () =>
  info(
    '原片留在当前标签页',
    '视频由浏览器解码，模型在本机运行。应用不上传原片，不保存历史。完成、取消或离开页面时释放原片与分析数据。成品只在当前页临时预览，下载后由你保管。\n\n浏览器和操作系统可能自行使用临时缓存。清空不会删除原始文件或已下载文件。',
  )
$('about').onclick = () =>
  info(
    '样片与模型',
    '三花猫来自 باسم 的 Calico kitten playing，按 CC BY-SA 4.0 改编。银灰猫来自 Tet 的 Moomin1，CC0。样片经过裁剪、静音和分屏。\n\n本地推理使用 RTMDet-Ins-tiny、RTMPose、Isa0 猫脸九点模型、OpenCV 猫脸级联与 ONNX Runtime Web。网页精细抠图使用可选的 Cutie 模型。动图编码使用 gifenc。详见随附 NOTICE.txt。',
  )
