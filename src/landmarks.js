// Only called by the browser worker, on analysis frames.
import * as ort from './ort.wasm.min.mjs'
import { features, distance } from './signals.js'

const sessions = new Map()
async function forward(name, image, d, side) {
  if (!sessions.has(name))
    sessions.set(
      name,
      ort.InferenceSession.create('./' + name + '.onnx', { executionProviders: ['wasm'] }),
    )
  const net = await sessions.get(name)
  const edge = Math.max(d.w, d.h) * (name === 'pose' ? 1.25 : 1.06)
  const x = d.x + (d.w - edge) / 2,
    y = d.y + (d.h - edge) / 2
  const ctx = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true })
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, side, side)
  ctx.drawImage(image, x, y, edge, edge, 0, 0, side, side)
  const rgb = ctx.getImageData(0, 0, side, side).data,
    n = side * side,
    data = new Float32Array(3 * n)
  const mean = name === 'pose' ? [123.675, 116.28, 103.53] : [0, 0, 0],
    sd = name === 'pose' ? [58.395, 57.12, 57.375] : [255, 255, 255]
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < n; i++) data[n * j + i] = (rgb[4 * i + j] - mean[j]) / sd[j]
  const input = new ort.Tensor('float32', data, [1, 3, side, side])
  const out = await net.run({ [net.inputNames[0]]: input })
  const tensors = net.outputNames.map((k) => out[k].data)
  input.dispose()
  return { x, y, edge, tensors }
}
function maximum(a, j) {
  const offset = j * 512
  let ix = 0
  for (let i = 1; i < 512; i++) if (a[offset + i] > a[offset + ix]) ix = i
  return [ix / 512, a[offset + ix]]
}
export async function pose(image, d) {
  const { x, y, edge, tensors } = await forward('pose', image, d, 256)
  return Array.from({ length: 17 }, (_, j) => {
    const [u, a] = maximum(tensors[0], j),
      [v, b] = maximum(tensors[1], j)
    return { x: x + u * edge, y: y + v * edge, c: Math.min(a, b) }
  })
}
export async function cat(image, d) {
  const {
    x,
    y,
    edge,
    tensors: [a],
  } = await forward('cat9', image, d, 224)
  return Array.from({ length: 9 }, (_, j) => ({ x: x + a[j * 2] * edge, y: y + a[j * 2 + 1] * edge }))
}
function onPet(d, p, pad = 1) {
  if (!p || p.x < 0 || p.y < 0 || p.x >= 512 || p.y >= 512) return false
  for (let j = Math.max(0, (p.y >> 3) - pad); j <= Math.min(63, (p.y >> 3) + pad); j++)
    for (let i = Math.max(0, (p.x >> 3) - pad); i <= Math.min(63, (p.x >> 3) + pad); i++)
      if (d.mask[j * 64 + i] > 110) return true
  return false
}
export async function analyseFace(image, rgb, d) {
  const pts = await pose(image, d)
  const [a, b, nose] = pts,
    eyes = [a, b].sort((p, q) => p.x - q.x)
  const span = distance(a, b),
    body = Math.max(d.w, d.h)
  const good = (p) => p.c > 0.31 && onPet(d, p)
  d.paws = [pts[7], pts[10]].filter(good)
  d.snout = good(nose) ? nose : null
  const valid =
    span >= 9 &&
    span < body * 0.64 &&
    good(a) &&
    good(b) &&
    good(nose) &&
    Math.abs(b.y - a.y) < span * 0.8 &&
    distance(a, nose) < span * 1.85 &&
    distance(b, nose) < span * 1.85
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  if (valid && !d.face) d.face = { ...mid, w: Math.min(body, span * 2.62), anchor: true }
  let landmarks
  if (d.kind === 15 && (valid || d.face?.votes >= 2)) {
    const w = Math.min(body * 1.14, valid ? span * 4.1 : d.face.w * 1.45)
    const at = valid ? mid : d.face
    const guess = await cat(image, { x: at.x - w / 2, y: at.y - w / 2, w, h: w })
    const s = distance(guess[0], guess[1])
    if (
      s > 9 &&
      s < body * 0.6 &&
      guess.slice(0, 3).every((p) => onPet(d, p)) &&
      guess[2].y > Math.min(guess[0].y, guess[1].y) &&
      (!valid ||
        (distance(guess[0], eyes[0]) + distance(guess[1], eyes[1]) < span * 0.85 &&
          s > span * 0.55 &&
          s < span * 1.55))
    )
      landmarks = guess
  }
  if (!valid && !landmarks) return
  const [l, r] = landmarks ? landmarks.slice(0, 2) : eyes
  const s = distance(l, r)
  const tip = (p) =>
    onPet(d, p, 2) && p.y < Math.max(l.y, r.y) && distance(p, l) < s * 3 && distance(p, r) < s * 3
      ? p
      : null
  const mouth = landmarks
    ? landmarks[2]
    : { x: nose.x - (r.y - l.y) * 0.24, y: nose.y + (r.x - l.x) * 0.24 }
  // For dogs the ear observations use the upper silhouette, not additional landmarks.
  const ears = landmarks ? [tip(landmarks[4]), tip(landmarks[7])] : [null, null]
  if (!landmarks)
    for (const [j, eye] of [l, r].entries()) {
      for (
        let v = Math.max(0, Math.floor((eye.y - s * 1.55) / 8));
        v * 8 < eye.y - s * 0.32 && !ears[j];
        v++
      ) {
        for (let i = 0; i < 64; i++) {
          const dx = ((i * 8 + 4 - eye.x) / s) * (j ? 1 : -1)
          if (dx > -0.18 && dx < 0.95 && d.mask[v * 64 + i] > 158) {
            ears[j] = tip({ x: 8 * i + 4, y: 8 * v + 4 })
            if (ears[j]) break
          }
        }
      }
    }
  const points = {
    l,
    r,
    ears,
    mouth: onPet(d, mouth) ? mouth : null,
    source: landmarks ? 'cat9' : 'pose',
  }
  d.signal = features(rgb, points)
}
