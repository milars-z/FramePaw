// Local replay on authorized test inputs, one fresh worker per clip.
// Use a 5.3 worker and swap only ORT provider, threads and model paths for controlled comparisons.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const origin = process.env.FRAMEPAW_URL || 'http://127.0.0.1:8774/'
const worker = execFileSync('git', ['show', '33582b5:src/cutie.js'], { encoding: 'utf8' })
const original = new Map(
  ['render.js', 'temporal.js'].map((file) => [
    origin + file,
    execFileSync('git', ['show', '33582b5:src/' + file], { encoding: 'utf8' }),
  ]),
)
const root = '.cache/opt54'
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: process.env.HIGH ? ['--force-high-performance-gpu'] : [],
})
try {
  const p = await b.newPage()
  let script
  const loaded = new Set()
  await p.route('**/*', (r) => {
    const req = r.request()
    assert(req.url().startsWith(origin) && req.method() === 'GET')
    if (original.has(req.url()))
      return r.fulfill({ body: original.get(req.url()), contentType: 'text/javascript' })
    if (req.url().endsWith('.onnx')) {
      const name = req.url().split('/').pop()
      assert(/^cutie-[a-z0-9-]+\.onnx$/.test(name))
      loaded.add(name)
      if (fs.existsSync('public/' + name)) return r.fulfill({ path: 'public/' + name })
    }
    if (req.url() === origin + 'runner.js')
      return r.fulfill({
        body: script,
        headers: { 'Cross-Origin-Embedder-Policy': 'require-corp' },
        contentType: 'text/javascript',
      })
    return r.continue()
  })
  await p.goto(origin)
  const adapter = await p.evaluate(async () => {
    const a = await navigator.gpu?.requestAdapter()
    if (!a) return null
    const { vendor, architecture, isFallbackAdapter } = a.info
    return { vendor, architecture, isFallbackAdapter }
  })
  console.log(adapter)
  for (const variant of process.argv.slice(2)) {
    const [backend, weights] = variant.split('-')
    script = worker.replace(
      "'./cutie-' + name",
      "'./cutie-" + (weights === 'fp32' ? '' : weights + '-') + "' + name",
    )
    if (weights !== 'fp32') assert(script.includes('cutie-' + weights + '-'))
    if (backend === 'gpu') {
      assert(adapter && !adapter.isFallbackAdapter)
      script = script.replace('ort.wasm.min', 'ort.webgpu.min').replace("['wasm']", "['webgpu','wasm']")
    } else script = script.replace('Math.min(4', 'Math.min(' + Number(backend.slice(3)))
    const dest = root + '/' + variant
    fs.mkdirSync(dest, { recursive: true })
    for (const n of process.env.CLIPS || '31524') {
      const folder = '.cache/vos/' + n
      const record = JSON.parse(fs.readFileSync(folder + '/input.json'))
      const images = record.kept.map(
        (_, i) =>
          'data:image/png;base64,' + fs.readFileSync(folder + '/' + i + '.png').toString('base64'),
      )
      loaded.clear()
      const { gif, bits, ...summary } = await p.evaluate(
        async ({ record, images }) => {
          const { paint, canvas, encode } = await import('./render.js')
          const { kept, cams, opt } = record
          const { stabilize } = await import('./temporal.js')
          stabilize(kept)
          const pixels = [],
            times = [],
            raw = canvas(384),
            binary = new Uint8Array((384 * 384 * kept.length) / 8)
          let worker
          for (const [i, f] of kept.entries()) {
            const img = new Image()
            img.src = images[i]
            await img.decode()
            const bitmap = await createImageBitmap(img)
            const start = performance.now()
            worker ??= new Worker('./runner.js', { type: 'module' })
            const matte = await new Promise((ok, fail) => {
              worker.onerror = (e) => fail(Error(e.message))
              worker.onmessage = ({ data }) =>
                data.error || !data.count ? fail(Error(data.error || 'empty')) : ok(data.matte)
              worker.postMessage({ frame: f.frame, bitmap, seeds: i ? null : f.selected }, [bitmap])
            })
            times.push(Math.round(performance.now() - start))
            raw.clearRect(0, 0, 384, 384)
            raw.drawImage(matte, 0, 0)
            const alpha = raw.getImageData(0, 0, 384, 384).data
            for (let k = 0; k < 384 * 384; k++)
              if (alpha[k * 4 + 3] > 127) binary[i * 18432 + (k >> 3)] |= 1 << k % 8
            const { x, y, w, h } = f.frame,
              video = canvas(w, h)
            video.drawImage(img, x, y, w, h, 0, 0, w, h)
            f.externalMatte = matte
            pixels.push(paint(video.canvas, f, cams[i], null, opt))
            matte.close()
          }
          worker.terminate()
          function to64(bytes) {
            let str = ''
            for (let j = 0; j < bytes.length; j += 32768)
              str += String.fromCharCode(...bytes.subarray(j, j + 32768))
            return btoa(str)
          }
          const gif = to64(new Uint8Array(await encode(pixels, opt).blob.arrayBuffer()))
          return { gif, bits: to64(binary), times, ms: times.reduce((a, b) => a + b, 0) }
        },
        { images, record },
      )
      const expected = ['image', 'read', 'write'].map(
        (name) => 'cutie-' + (weights === 'fp32' ? '' : weights + '-') + name + '.onnx',
      )
      assert.deepEqual([...loaded].sort(), expected)
      fs.writeFileSync(dest + '/' + n + '.gif', Buffer.from(gif, 'base64'))
      fs.writeFileSync(dest + '/' + n + '.bits', Buffer.from(bits, 'base64'))
      fs.writeFileSync(dest + '/' + n + '.json', JSON.stringify({ adapter, expected, ...summary }))
      console.log(variant, n, summary.ms, summary.times.slice(0, 3))
    }
  }
} finally {
  await b.close()
}
