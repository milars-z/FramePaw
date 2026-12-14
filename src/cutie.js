// One worker per export. Memory belongs to one continuous shot only.
import { cutiePack } from './features.js'
let ort, gpu
async function init(useGPU) {
  gpu = useGPU
  ort = gpu ? await import('./ort.webgpu.min.mjs') : await import('./ort.wasm.min.mjs')
  const threads = Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 2))
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(gpu ? 4 : 8, threads) : 1
  ort.env.wasm.wasmPaths = new URL('./', self.location.href).href
}
const size = 384,
  area = size * size,
  tokens = (size / 16) ** 2
const canvas = new OffscreenCanvas(size, size)
const ctx = canvas.getContext('2d', { willReadFrequently: true })
const tensor = (data, ...dims) => new ort.Tensor('float32', data, [1, ...dims])
const load = (name) =>
  ort.InferenceSession.create(
    './cutie-' + (cutiePack === 'fp32' ? '' : cutiePack + '-') + name + '.onnx',
    {
      executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'],
    },
  )
let encoder, decoder, writer, sensory, active, mask, bank, memory, step

function reset(seeds) {
  step = 0
  bank = []
  memory = null
  sensory = tensor(new Float32Array(2 * 256 * tokens), 2, 256, 24, 24)
  active = tensor(Float32Array.of(1, Number(seeds.length > 1)), 2, 1, 1)
  const data = new Float32Array(2 * area)
  const small = new OffscreenCanvas(64, 64).getContext('2d')
  for (const [id, s] of seeds.entries()) {
    const grid = small.createImageData(64, 64)
    for (let i = 0; i < 4096; i++) {
      const x = (i % 64) * 8 + 4,
        y = (i >> 6) * 8 + 4
      if (x >= s.x - 4 && x <= s.x + s.w + 4 && y >= s.y - 4 && y <= s.y + s.h + 4)
        grid.data[i * 4 + 3] = s.mask[i]
    }
    small.putImageData(grid, 0, 0)
    ctx.clearRect(0, 0, size, size)
    ctx.drawImage(small.canvas, 0, 0, size, size)
    const full = ctx.getImageData(0, 0, size, size).data
    for (let i = 0; i < area; i++)
      if (full[i * 4 + 3] > 127) {
        data[i] = Number(id === 0)
        data[i + area] = Number(id !== 0)
      }
  }
  mask = tensor(data, 2, size, size)
}

// Append along the token axis, retaining the initial reference and four recent writes.
function join(name, channels) {
  const length = bank.length * tokens,
    dst = new Float32Array(channels * length)
  bank.forEach((item, j) => {
    const src = item[name].data
    for (let i = 0; i < channels; i++)
      dst.set(src.subarray(i * tokens, (i + 1) * tokens), i * length + j * tokens)
  })
  return tensor(dst, channels, length)
}

async function track({ bitmap, seeds, frame, useGPU }) {
  if (!encoder) {
    await init(useGPU)
    encoder = await load('image')
    writer = await load('write')
    decoder = await load('read')
    if (gpu && !ort.env.webgpu.device) throw Error('WebGPU 不可用')
  }
  if (seeds) reset(seeds)
  ctx.clearRect(0, 0, size, size)
  ctx.drawImage(bitmap, 0, 0, size, size)
  bitmap.close()
  const pixels = ctx.getImageData(0, 0, size, size).data,
    data = new Float32Array(3 * area)
  for (let i = 0; i < area; i++)
    for (let c = 0; c < 3; c++) data[c * area + i] = pixels[4 * i + c] / 255
  const image = tensor(data, 3, size, size)
  const { f8, f4, pix, key, shrink, selection } = await encoder.run({ image })
  if (memory) {
    const result = await decoder.run({
      f8,
      f4,
      pix,
      key,
      selection,
      sensory,
      last: mask,
      ...memory,
      active,
    })
    mask = result.mask
    sensory = result.state
  }
  if (step++ % 5 === 0) {
    const { values, state, objects } = await writer.run({ image, pix, sensory, mask })
    sensory = state
    if (memory) {
      const prev = memory.objects.data
      for (let i = 0; i < prev.length; i++) objects.data[i] += prev[i]
    }
    bank.push({ key, shrink, values })
    if (bank.length > 5) bank.splice(1, 1)
    memory = { keys: join('key', 64), shrinks: join('shrink', 1), values: join('values', 512), objects }
  }
  const out = ctx.createImageData(size, size),
    prob = mask.data
  let count = 0
  for (let i = 0; i < area; i++) {
    const x = (((i % size) + 0.5) * 512) / size,
      y = ((Math.floor(i / size) + 0.5) * 512) / size
    if (x < frame.x || x >= frame.x + frame.w || y < frame.y || y >= frame.y + frame.h) continue
    const a = prob[i],
      b = prob[i + area]
    if (Math.max(a, b) > 1 - a - b) {
      out.data[i * 4 + 3] = 255
      count++
    }
  }
  ctx.putImageData(out, 0, 0)
  const matte = canvas.transferToImageBitmap()
  self.postMessage({ matte, count }, [matte])
}
self.onmessage = ({ data }) => track(data).catch((e) => self.postMessage({ error: String(e) }))
