import { GIFEncoder, quantize, applyPalette } from './gifenc.js'
import { color, center } from './tracks.js'
import { petMatte } from './matte.js'
import { competingMask } from './foreground.js'
const petMattes = new WeakMap()
function refined(d) {
  if (!petMattes.has(d)) petMattes.set(d, petMatte(d))
  return petMattes.get(d)
}
export function canvas(w, h = w) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d', { willReadFrequently: true })
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
function matte(d, stable) {
  const small = canvas(64),
    p = small.createImageData(64, 64)
  const alpha = stable || (d.kind ? refined(d).alpha : d.mask)
  for (let i = 0; i < 4096; i++) p.data[4 * i + 3] = alpha[i]
  small.putImageData(p, 0, 0)
  const mask = canvas(512)
  if (!d.kind) {
    mask.beginPath()
    mask.rect(d.x - 4, d.y - 4, d.w + 8, d.h + 8)
    mask.clip()
  }
  mask.drawImage(small.canvas, 0, 0, 512, 512)
  const a = mask.getImageData(0, 0, 512, 512)
  for (let i = 3; i < a.data.length; i += 4) a.data[i] = clamp((a.data[i] - 85) * 3.25, 0, 255)
  mask.putImageData(a, 0, 0)
  return mask
}
export function overlay(ctx, f, ids) {
  const { x, y, w, h } = f.frame
  ctx.clearRect(0, 0, w, h)
  for (const d of f.pets) {
    const mask = matte(d)
    mask.globalCompositeOperation = 'source-in'
    mask.fillStyle = color(d.track)
    mask.fillRect(0, 0, 512, 512)
    ctx.globalAlpha = ids.has(d.track) ? 0.48 : 0.12
    ctx.drawImage(mask.canvas, (d.dx || 0) - x, (d.dy || 0) - y)
    ctx.globalAlpha = 1
    const [a, b] = center(d),
      u = clamp(a - x + (d.dx || 0), 14, w - 14),
      v = clamp(b - y + (d.dy || 0), 14, h - 14)
    ctx.beginPath()
    ctx.arc(u, v, 12, 0, 2 * Math.PI)
    ctx.fillStyle = color(d.track)
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = 'white'
    ctx.stroke()
    ctx.fillStyle = '#142437'
    ctx.font = 'bold 14px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(d.track, u, v + 5)
  }
}
export function capture(video, frame) {
  const c = canvas(512)
  c.drawImage(video, frame.x, frame.y, frame.w, frame.h)
  return c
}
export function captureOcclusionGrid(video, frame) {
  const c = canvas(64)
  c.drawImage(video, frame.x / 8, frame.y / 8, frame.w / 8, frame.h / 8)
  return c.getImageData(0, 0, 64, 64).data
}
// Build one stationary plate from clean observations. Diffuse neighbouring colours into unseen areas.
export function background(samples, frame) {
  const n = 128,
    s = n * n,
    counts = new Uint8Array(s),
    sum = new Float32Array(s * 3)
  for (const { img, objects } of samples) {
    const small = canvas(n)
    small.drawImage(img.canvas, 0, 0, n, n)
    const pixels = small.getImageData(0, 0, n, n).data
    const blocked = new Uint8Array(s)
    for (const a of objects)
      for (let i = 0; i < 4096; i++)
        if (a.mask[i] > 50) {
          const x = (i % 64) * 2,
            y = (i >> 6) * 2
          for (let j = Math.max(0, y - 4); j < Math.min(n, y + 6); j++)
            blocked.fill(1, j * n + Math.max(0, x - 4), j * n + Math.min(n, x + 6))
        }
    for (let i = 0; i < s; i++) {
      const x = (i % n) * 4 + 2,
        y = Math.floor(i / n) * 4 + 2
      if (blocked[i] || x < frame.x || x >= frame.x + frame.w || y < frame.y || y >= frame.y + frame.h)
        continue
      counts[i]++
      for (let k = 0; k < 3; k++) sum[3 * i + k] += pixels[4 * i + k]
    }
  }
  const queue = []
  for (let i = 0; i < s; i++)
    if (counts[i]) {
      for (let k = 0; k < 3; k++) sum[i * 3 + k] /= counts[i]
      queue.push(i)
    }
  const plate = canvas(512)
  plate.fillStyle = '#f9eddb'
  plate.fillRect(0, 0, 512, 512)
  if (!queue.length) return plate.canvas
  for (let j = 0; j < queue.length; j++) {
    const i = queue[j]
    for (const t of [i + 1, i - 1, i - n, i + n])
      if (t >= 0 && t < s && !counts[t] && Math.abs((i % n) - (t % n)) <= 1) {
        for (let k = 0; k < 3; k++) sum[t * 3 + k] = sum[i * 3 + k]
        counts[t] = 1
        queue.push(t)
      }
  }
  const low = canvas(n),
    p = low.createImageData(n, n)
  for (let i = 0; i < s; i++) {
    for (let k = 0; k < 3; k++) p.data[i * 4 + k] = sum[i * 3 + k]
    p.data[i * 4 + 3] = 255
  }
  low.putImageData(p, 0, 0)
  plate.filter = 'blur(8px)'
  plate.drawImage(low.canvas, -4, -4, 520, 520)
  return plate.canvas
}
export function camera(frames, view, point) {
  const all = frames.flatMap((f) => f.selected)
  if (!all.length) throw Error('这一段没有找到选中的宠物，请换一段或开启灵敏识别。')
  const x = Math.min(...all.map((d) => d.x)),
    y = Math.min(...all.map((d) => d.y))
  const w = Math.max(...all.map((d) => d.x + d.w)) - x,
    h = Math.max(...all.map((d) => d.y + d.h)) - y
  const group = { x: x + w / 2, y: y + h / 2, size: Math.max(w, h) * 1.13 }
  const faces = all.filter((d) => d.face)
  const single = new Set(all.map((d) => d.track)).size === 1
  if (!single || view === 'group' || (view === 'auto' && !point)) return frames.map(() => group)
  // One fixed crop for a steady face. Outlying eye detections no longer pump the zoom.
  if (!point && faces.length >= Math.max(3, frames.length * 0.55)) {
    const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]
    const x = median(faces.map((a) => a.face.x)),
      y = median(faces.map((a) => a.face.y))
    const span = median(faces.map((a) => a.face.w))
    const good = faces.filter(
      (a) =>
        Math.hypot(a.face.x - x, a.face.y - y) < 0.45 * span && Math.abs(a.face.w - span) < 0.4 * span,
    )
    if (good.length >= faces.length * 0.8) {
      const size = Math.min(group.size, Math.max(88, 1.48 * span))
      return frames.map(() => ({ x, y: y - 0.09 * span, size }))
    }
  }
  const reference = faces[0]
  const rel = reference
    ? [(reference.face.x - reference.x) / reference.w, (reference.face.y - reference.y) / reference.h]
    : [0.5, 0.38]
  let last
  return frames.map((f) => {
    const d = f.selected[0]
    if (!d) return last || group
    const size = Math.min(
      group.size,
      Math.max(68, (d.face?.w || Math.max(d.w, d.h) * 0.43) * (view === 'auto' ? 2.5 : 1.78)),
    )
    const target = {
      x: point ? d.x + point[0] * d.w : (d.face?.x ?? d.x + d.w * rel[0]),
      y: point ? d.y + point[1] * d.h : (d.face?.y ?? d.y + d.h * rel[1]),
      size,
    }
    if (!last) return (last = target)
    for (const key of ['x', 'y', 'size']) {
      const drift = target[key] - last[key]
      target[key] =
        last[key] + (Math.abs(drift) < size * 0.035 ? 0 : drift * (key === 'size' ? 0.12 : 0.26))
    }
    return (last = target)
  })
}
// Bounded local sharpening in face coordinates. Do not modify the silhouette
// or mix textures from other frames; keep eyes, whiskers and markings recognizable.
function enhanceFaces(ctx, pets, cam) {
  const s = ctx.canvas.width
  if (!pets.some((a) => a.face)) return
  const original = ctx.getImageData(0, 0, s, s),
    data = original.data
  const pixels = new Uint8ClampedArray(data)
  const scale = s / cam.size
  for (const d of pets) {
    if (!d.face) continue
    const x = (d.face.x - cam.x) * scale + s / 2,
      y = (d.face.y - cam.y) * scale + s / 2
    const radius = Math.max(12, d.face.w * 0.84 * scale)
    for (let j = Math.max(2, Math.floor(y - radius)); j <= Math.min(s - 3, y + radius); j++)
      for (let i = Math.max(2, Math.floor(x - radius)); i <= Math.min(s - 3, x + radius); i++) {
        const weight = 1 - ((i - x) ** 2 + (j - y) ** 2) / (radius * radius)
        if (weight <= 0) continue
        const p = (j * s + i) * 4
        if (
          pixels[p + 3] < 245 ||
          pixels[p + 11] < 245 ||
          pixels[p - 5] < 245 ||
          pixels[p + 8 * s + 3] < 245 ||
          pixels[p - 8 * s + 3] < 245
        )
          continue
        for (let c = p; c < p + 3; c++) {
          const avg = (pixels[c - 8] + pixels[c + 8] + pixels[c - 8 * s] + pixels[c + 8 * s]) / 4
          data[c] = pixels[c] + weight * clamp((pixels[c] - avg) * 0.52, -16, 16)
        }
      }
  }
  ctx.putImageData(original, 0, 0)
}
function stylize(ctx, opt) {
  const s = ctx.canvas.width,
    step = opt.style === 'pixel' ? Math.round(128 - opt.q * 0.58) : s
  const out = canvas(step)
  out.filter = 'saturate(' + (1 + opt.q * 0.002) + ') contrast(' + (1 + opt.q * 0.0008) + ')'
  out.drawImage(ctx.canvas, 0, 0, step, step)
  const p = out.getImageData(0, 0, step, step),
    a = p.data
  const quantum = opt.q === 0 ? 1 : Math.round(2 + opt.q * 0.22)
  for (let i = 0; i < a.length; i += 4)
    if (a[i + 3] > 0) {
      for (let k = 0; k < 3; k++) a[i + k] = Math.round(a[i + k] / quantum) * quantum
    }
  out.putImageData(p, 0, 0)
  const result = canvas(s)
  result.imageSmoothingEnabled = false
  result.drawImage(out.canvas, 0, 0, s, s)
  if (opt.style === 'sticker') {
    // Keep translucent boundary pixels from adding up to solid white outside the subject.
    const edge = out.getImageData(0, 0, step, step)
    for (let i = 3; i < edge.data.length; i += 4) edge.data[i] = edge.data[i] >= 128 ? 255 : 0
    out.putImageData(edge, 0, 0)
    result.globalCompositeOperation = 'destination-over'
    result.shadowColor = 'white'
    result.shadowBlur = 0
    for (let j = 0; j < 16; j++) {
      result.shadowOffsetX = Math.cos((j * Math.PI) / 8) * s * 0.013
      result.shadowOffsetY = Math.sin((j * Math.PI) / 8) * s * 0.013
      result.drawImage(out.canvas, 0, 0, s, s)
    }
  }
  return result
}
// A stationary rounded window for intertwined animals. No pet pixels depend on matte quality.
function sceneWindow(video, frame, cam, opt) {
  const s = opt.size
  const rect = canvas(s)
  const w = Math.min(frame.w, cam.size),
    h = Math.min(frame.h, cam.size)
  const x = clamp(cam.x - w / 2, frame.x, frame.x + frame.w - w),
    y = clamp(cam.y - h / 2, frame.y, frame.y + frame.h - h)
  const zoom = (s * 0.945) / Math.max(w, h)
  const left = (s - w * zoom) / 2,
    top = (s - h * zoom) / 2
  rect.beginPath()
  rect.roundRect(left, top, w * zoom, h * zoom, s * 0.066)
  rect.clip()
  rect.drawImage(
    video,
    ((x - frame.x) / frame.w) * video.videoWidth,
    ((y - frame.y) / frame.h) * video.videoHeight,
    (w / frame.w) * video.videoWidth,
    (h / frame.h) * video.videoHeight,
    left,
    top,
    w * zoom,
    h * zoom,
  )
  return stylize(rect, opt)
}
export function paint(video, f, cam, plate, opt, repair) {
  const s = opt.size,
    dest = canvas(s),
    fg = canvas(512),
    { size } = cam,
    left = cam.x - size / 2,
    top = cam.y - size / 2
  if (opt.mode === 'framed') {
    dest.drawImage(sceneWindow(video, f.frame, cam, opt).canvas, 0, 0)
    return finish(dest, opt)
  }
  if (f.externalMatte) fg.drawImage(f.externalMatte, 0, 0, 512, 512)
  else if (f.stableMask) fg.drawImage(matte({ kind: 1 }, f.stableMask).canvas, 0, 0)
  else for (const d of f.selected) fg.drawImage(matte(d).canvas, 0, 0)
  fg.globalCompositeOperation = 'destination-out'
  for (const d of f.objects)
    if (!d.kind && d.score > 0.38 && !competingMask(d, f.selected) && !f.duplicatePeople?.has(d))
      fg.drawImage(matte(d, f.externalMatte && f.personEdges?.get(d)).canvas, 0, 0)
  if (f.interactionMask) {
    const map = canvas(64),
      image = map.createImageData(64, 64)
    for (let p = 0; p < 4096; p++) image.data[p * 4 + 3] = f.interactionMask[p]
    map.putImageData(image, 0, 0)
    fg.globalCompositeOperation = 'source-over'
    fg.drawImage(map.canvas, 0, 0, 512, 512)
  }
  fg.globalCompositeOperation = 'source-in'
  fg.drawImage(capture(video, f.frame).canvas, 0, 0)
  if (repair) {
    const matte = canvas(64),
      image = matte.createImageData(64, 64)
    for (let k = 0; k < 4096; k++) image.data[4 * k + 3] = repair.alpha[k]
    matte.putImageData(image, 0, 0)
    const patch = canvas(512)
    patch.drawImage(repair.image, repair.dx * 8, repair.dy * 8)
    patch.globalCompositeOperation = 'destination-in'
    patch.drawImage(matte.canvas, 0, 0, 512, 512)
    fg.globalCompositeOperation = 'source-over'
    fg.drawImage(patch.canvas, 0, 0)
  }
  dest.drawImage(fg.canvas, left, top, size, size, 0, 0, s, s)
  if (opt.style !== 'pixel') enhanceFaces(dest, f.selected, cam)
  const layer = stylize(dest, opt)
  dest.clearRect(0, 0, s, s)
  if (opt.bg !== 'clear') {
    dest.fillStyle = opt.bg === 'cream' ? '#ffedce' : '#e8e1d5'
    dest.fillRect(0, 0, s, s)
    if (plate) dest.drawImage(plate, left, top, size, size, 0, 0, s, s)
  }
  dest.drawImage(layer.canvas, 0, 0)
  return finish(dest, opt)
}
function finish(dest, opt) {
  const s = opt.size
  if (opt.caption) {
    const text = opt.caption,
      sz = Math.round(s * 0.109)
    dest.font = '900 ' + sz + 'px "Microsoft YaHei",sans-serif'
    dest.textAlign = 'center'
    dest.lineJoin = 'round'
    dest.strokeStyle = '#2a2332'
    dest.lineWidth = sz * 0.16
    dest.strokeText(text, s / 2, s * 0.93, s * 0.9)
    dest.fillStyle = 'white'
    dest.fillText(text, s / 2, s * 0.93, s * 0.9)
  }
  return dest.getImageData(0, 0, s, s).data
}
export function encode(frames, opt) {
  // Reserve index 0 even when the source contains black. One palette avoids background shimmer.
  const sample = []
  for (const a of frames) {
    const step = 4 * Math.max(1, Math.floor(((a.length / 4) * frames.length) / 85000))
    for (let i = 0; i < a.length; i += step)
      if (a[i + 3] > 127) sample.push(a[i], a[i + 1], a[i + 2], 255)
  }
  if (!sample.length) throw Error('抠图结果为空，请换一个片段。')
  const palette = quantize(new Uint8Array(sample), 253)
  palette.push([255, 255, 255], [42, 35, 50])
  const gif = GIFEncoder(),
    s = opt.size
  const indexed = frames.map((a) => {
    const p = applyPalette(a, palette)
    for (let j = 0; j < p.length; j++) p[j] = a[j * 4 + 3] > 127 ? p[j] + 1 : 0
    return p
  })
  const seq = opt.bounce ? [...indexed, ...indexed.slice(1, -1).reverse()] : indexed
  const same = indexed.every((a) => a.every((v, i) => v === indexed[0][i]))
  for (let i = 0; i < seq.length; i++)
    gif.writeFrame(seq[i], s, s, {
      palette: i ? undefined : [[0, 0, 0], ...palette],
      transparent: opt.bg === 'clear',
      transparentIndex: 0,
      dispose: 2,
      repeat: 0,
      delay:
        (i === opt.hold ? 120 : 0) +
        10 * (Math.round(((i + 1) * 100) / opt.fps) - Math.round((i * 100) / opt.fps)),
    })
  gif.finish()
  return { blob: new Blob([gif.bytes()], { type: 'image/gif' }), count: seq.length, same }
}
