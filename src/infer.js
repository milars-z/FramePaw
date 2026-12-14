import * as ort from './ort.wasm.min.mjs'
import { catFace } from './face.js'
import { analyseFace } from './landmarks.js'
import { overlap, describe } from './tracks.js'
const size = 512,
  N = size / 8,
  L = N * N,
  labels = {
    0: '人',
    14: '鸟',
    15: '猫',
    16: '狗',
    17: '马',
    18: '羊',
    19: '牛',
    20: '象',
    21: '熊',
    22: '斑马',
    23: '长颈鹿',
  }
ort.env.wasm.numThreads = self.crossOriginIsolated
  ? Math.min(8, Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 2)))
  : 1
ort.env.wasm.wasmPaths = new URL('./', self.location.href).href
const canvas = new OffscreenCanvas(size, size)
const ctx = canvas.getContext('2d', { willReadFrequently: true })
let session, stages
function decodeMask(det, proto) {
  // RTMDet-Ins dynamic filters. Layout 80+64+8 weights then 8+8+1 biases.
  const { ax, ay, stride, k, x, y, w, h } = det
  const v = new Float32Array(10),
    a = new Float32Array(8),
    b = new Float32Array(8)
  const data = new Uint8ClampedArray(L)
  function layer(input, n, output, offset, bias) {
    for (let j = 0; j < 8; j++) {
      let s = k[bias + j]
      for (let i = 0; i < n; i++) s += input[i] * k[offset++]
      output[j] = Math.max(0, s)
    }
  }
  for (let j = Math.max(0, Math.floor(y / 8) - 2); j < Math.min(N, (y + h) / 8 + 2); j++)
    for (let i = Math.max(0, Math.floor(x / 8) - 2); i < Math.min(N, (x + w) / 8 + 2); i++) {
      const p = j * N + i
      v[0] = (ax - i * 8) / (stride * 8)
      v[1] = (ay - j * 8) / (stride * 8)
      for (let q = 0; q < 8; q++) v[q + 2] = proto[q * L + p]
      layer(v, 10, a, 0, 152)
      layer(a, 8, b, 80, 160)
      let logit = k[168]
      for (let q = 0; q < 8; q++) logit += b[q] * k[144 + q]
      data[p] = 255 / (1 + Math.exp(-logit))
    }
  return data
}
function candidates(pred, frame) {
  const list = []
  for (let l = 0; l < 3; l++) {
    const stride = 8 << l,
      n = size / stride,
      count = n * n,
      classes = pred[l + 3],
      dist = pred[l + 6]
    for (let i = 0; i < count; i++) {
      let id = -1,
        max = -2.65
      for (let j = 0; j < 80; j++) {
        const v = classes[j * count + i]
        if (v > max) {
          max = v
          id = j
        }
      }
      if (!(id in labels)) continue
      const ax = (i % n) * stride,
        ay = Math.floor(i / n) * stride
      const x = Math.max(frame.x, ax - stride * Math.max(0, dist[i])),
        y = Math.max(frame.y, ay - stride * Math.max(0, dist[count + i]))
      const w = Math.min(frame.x + frame.w, ax + stride * Math.max(0, dist[2 * count + i])) - x
      const h = Math.min(frame.y + frame.h, ay + stride * Math.max(0, dist[3 * count + i])) - y
      if (w > 10 && h > 10)
        list.push({ x, y, w, h, ax, ay, stride, id, score: 1 / (1 + Math.exp(-max)), i, l, count })
    }
  }
  const kept = []
  for (const d of list.sort((a, b) => b.score - a.score)) {
    if (kept.some((a) => !!a.id === !!d.id && overlap(a, d) > 0.52)) continue
    kept.push(d)
    if (kept.length === 12) break
  }
  return kept
}
async function run(bitmap, checkFace) {
  if (!session) {
    stages = await (await fetch('./cat.json')).json()
    session = await ort.InferenceSession.create('./pet.onnx', { executionProviders: ['wasm'] })
  }
  const r = size / Math.max(bitmap.width, bitmap.height),
    w = Math.round(bitmap.width * r),
    h = Math.round(bitmap.height * r)
  const x = (size - w) >> 1,
    y = (size - h) >> 1
  ctx.fillStyle = '#727272'
  ctx.fillRect(0, 0, size, size)
  ctx.drawImage(bitmap, x, y, w, h)
  bitmap.close()
  const rgb = ctx.getImageData(0, 0, size, size).data,
    m = size * size
  const data = new Float32Array(3 * m),
    gray = new Uint8Array(m)
  for (let i = 0; i < m; i++) {
    const p = 4 * i
    data[i] = (rgb[p + 2] / 255 - 0.406) / 0.225
    data[i + m] = (rgb[p + 1] / 255 - 0.456) / 0.224
    data[i + 2 * m] = (rgb[p] / 255 - 0.485) / 0.229
    gray[i] = 0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2]
  }
  const input = new ort.Tensor('float32', data, [1, 3, size, size])
  const result = await session.run({ x0: input })
  const pred = session.outputNames.map((key) => result[key].data),
    frame = { x, y, w, h }
  const objects = []
  for (const d of candidates(pred, frame)) {
    d.k = Float32Array.from({ length: 169 }, (_, i) => pred[d.l][i * d.count + d.i])
    const mask = decodeMask(d, pred[9])
    const feature = describe(d, mask, rgb)
    if (!feature) continue
    if (
      objects.some((a) => {
        if (!!a.kind !== !!d.id || overlap(a, d) < 0.06) return false
        let common = 0
        for (let j = 0; j < L; j++) if (a.mask[j] > 142 && mask[j] > 142) common++
        return common > 0.68 * Math.min(a.area, feature.area)
      })
    )
      continue
    const face = checkFace && d.id === 15 && d.score > 0.2 ? catFace(gray, size, d, stages) : null
    objects.push({
      x: d.x,
      y: d.y,
      w: d.w,
      h: d.h,
      kind: d.id,
      label: labels[d.id],
      score: d.score,
      mask,
      face,
      ...feature,
    })
  }
  const thumb = []
  for (let j = 0; j < 8; j++)
    for (let i = 0; i < 8; i++)
      thumb.push(gray[Math.floor(y + ((j + 0.5) * h) / 8) * size + Math.floor(x + ((i + 0.5) * w) / 8)])
  return { objects, frame, thumb }
}
function restore(d) {
  d.x = size - d.x - d.w
  if (d.face) d.face.x = size - d.face.x
  for (let i = 0; i < L; i += N) d.mask.subarray(i, i + N).reverse()
  d.hist = d.hist.map((_, i, hist) => hist[i + (Math.floor(i / 12) % 2 ? -12 : 12)])
  return d
}
async function inspect(bitmap, checkFace) {
  const base = await run(bitmap, checkFace)
  const pets = base.objects.filter((d) => d.kind)
  // Only retry weak frames. Motion blur and heavy compression are common in chat clips.
  if (pets.some((d) => d.score > 0.72) || pets.filter((d) => d.score > 0.32).length >= 2) return base
  const { x, y, w, h } = base.frame
  const mirror = new OffscreenCanvas(w, h)
  const c = mirror.getContext('2d')
  c.filter = 'contrast(1.2) saturate(.7)'
  c.translate(w, 0)
  c.scale(-1, 1)
  c.drawImage(canvas, x, y, w, h, 0, 0, w, h)
  const retry = await run(mirror.transferToImageBitmap(), checkFace)
  const unused = new Set(pets)
  for (const b of retry.objects.filter((d) => d.kind && d.score >= 0.13).map(restore)) {
    const a = [...unused].sort((u, v) => overlap(v, b) - overlap(u, b))[0]
    if (!a || overlap(a, b) < 0.45) {
      if (b.score > 0.43 && pets.every((o) => overlap(b, o) < 0.24)) base.objects.push(b)
      continue
    }
    unused.delete(a)
    const conflict = a.kind !== b.kind
    const strength = Math.max(a.score, b.score)
    // Consensus is a tracking score, not a calibrated class probability.
    const support = Math.min(a.score, b.score) * 0.56
    if (a.score < b.score) Object.assign(a, b)
    if (strength < 0.32) a.score = strength + support
    if (conflict || strength < 0.32) a.label = '宠物'
  }
  return base
}
self.onmessage = async ({ data }) => {
  try {
    // The mirrored retry mutates the detection canvas. Always measure on the original.
    const original = data.face ? new OffscreenCanvas(512, 512) : null
    const raw = original?.getContext('2d', { willReadFrequently: true })
    if (raw) {
      const scale = 512 / Math.max(data.bitmap.width, data.bitmap.height)
      const w = Math.round(data.bitmap.width * scale),
        h = Math.round(data.bitmap.height * scale)
      raw.drawImage(data.bitmap, (512 - w) >> 1, (512 - h) >> 1, w, h)
    }
    const frame = await inspect(data.bitmap, data.face)
    if (raw) {
      // Store a small in-memory preview, never the complete frame.
      const preview = new OffscreenCanvas(144, 90)
      const { x, y, w, h } = frame.frame
      const scale = Math.min(144 / w, 90 / h)
      const ctx = preview.getContext('2d')
      ctx.fillStyle = '#f7f0e6'
      ctx.fillRect(0, 0, 144, 90)
      ctx.drawImage(
        original,
        x,
        y,
        w,
        h,
        (144 - w * scale) / 2,
        (90 - h * scale) / 2,
        w * scale,
        h * scale,
      )
      frame.preview = ctx.getImageData(0, 0, 144, 90)
      const rgb = raw.getImageData(0, 0, 512, 512).data
      const pets = frame.objects.filter(
        (d) => [15, 16].includes(d.kind) && d.score >= 0.21 && Math.min(d.w, d.h) >= 35,
      )
      for (const d of pets.sort((a, b) => b.area * b.score - a.area * a.score).slice(0, 3)) {
        await analyseFace(original, rgb, d)
      }
    }
    self.postMessage(frame)
  } catch (e) {
    self.postMessage({ error: String(e.message || e) })
  }
}
