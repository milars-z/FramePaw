// Re-render cached Web masks with the current occlusion rules, without re-running inference.
import fs from 'node:fs'
import { chromium } from 'playwright-core'
const b = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const p = await b.newPage()
  await p.goto(process.env.FRAMEPAW_URL || 'http://127.0.0.1:8775/')
  for (const variant of process.argv.slice(2)) {
    const root = '.cache/opt54/',
      out = root + variant + '-final'
    fs.mkdirSync(out, { recursive: true })
    for (const n of process.env.CLIPS || '31524') {
      const folder = '.cache/vos/' + n,
        file = root + variant + '/' + n
      const record = JSON.parse(fs.readFileSync(folder + '/input.json'))
      const images = record.kept.map(
        (_, i) =>
          'data:image/png;base64,' + fs.readFileSync(folder + '/' + i + '.png').toString('base64'),
      )
      const bits = fs.readFileSync(file + '.bits').toString('base64')
      const gif = await p.evaluate(
        async ({ record, images, bits }) => {
          const { canvas, paint, encode } = await import('./render.js')
          const { stabilize } = await import('./temporal.js')
          const { kept, cams, opt } = record
          stabilize(kept)
          const binary = atob(bits),
            pixels = []
          for (const [i, f] of kept.entries()) {
            const raw = canvas(384),
              mask = raw.createImageData(384, 384)
            for (let k = 0; k < 384 * 384; k++)
              if (binary.charCodeAt(i * 18432 + (k >> 3)) & (1 << k % 8)) mask.data[k * 4 + 3] = 255
            raw.putImageData(mask, 0, 0)
            const { x, y, w, h } = f.frame,
              video = canvas(w, h)
            const img = new Image()
            img.src = images[i]
            await img.decode()
            video.drawImage(img, x, y, w, h, 0, 0, w, h)
            f.externalMatte = await createImageBitmap(raw.canvas)
            pixels.push(paint(video.canvas, f, cams[i], null, opt))
            f.externalMatte.close()
          }
          const bytes = new Uint8Array(await encode(pixels, opt).blob.arrayBuffer())
          let str = ''
          for (let j = 0; j < bytes.length; j += 32768)
            str += String.fromCharCode(...bytes.subarray(j, j + 32768))
          return btoa(str)
        },
        { record, images, bits },
      )
      fs.writeFileSync(out + '/' + n + '.gif', Buffer.from(gif, 'base64'))
      for (const ext of ['bits', 'json']) fs.copyFileSync(file + '.' + ext, out + '/' + n + '.' + ext)
    }
  }
} finally {
  await b.close()
}
