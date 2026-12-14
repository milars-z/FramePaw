// Replay authorized decoded inputs. The product does not load local Python models.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const base = process.env.FRAMEPAW_URL || 'http://127.0.0.1:8770/'
const data = (file) => 'data:image/png;base64,' + fs.readFileSync(file).toString('base64')
try {
  const page = await browser.newPage()
  await page.goto(base)
  const modes = process.argv.slice(2)
  for (const n of [1, 3, 5, 4, 2]) {
    const folder = '.cache/vos/' + n
    const record = JSON.parse(fs.readFileSync(folder + '/input.json'))
    for (const mode of modes) {
      const neural = ['sam', 'cutie'].includes(mode)
      if (neural && !fs.existsSync(folder + '/' + mode + '/seconds.txt')) continue
      if (mode === 'face' && n !== 5) continue
      const images = record.kept.map((_, i) => data(folder + '/' + i + '.png'))
      const masks = neural
        ? record.kept.map((_, i) => data(folder + '/' + mode + '/' + i + '.png'))
        : null
      const result = await page.evaluate(
        async ({ record, images, masks, mode }) => {
          const { paint, canvas, camera, encode } = await import('./render.js')
          const { stabilize, holdIndex } = await import('./temporal.js')
          async function decode(url) {
            const img = new Image()
            img.src = url
            await img.decode()
            return img
          }
          const { kept, opt } = record
          const start = performance.now()
          const adjusted = stabilize(kept)
          const ms = Math.round(performance.now() - start)
          const cameras = camera(kept, mode === 'face' ? 'face' : 'auto', null)
          if (mode === 'face') opt.hold = holdIndex(kept, 2)
          const pixels = []
          for (const [i, f] of kept.entries()) {
            if (masks) {
              const img = await decode(masks[i])
              const src = canvas(512)
              src.drawImage(img, 0, 0)
              const alpha = src.getImageData(0, 0, 512, 512)
              for (let k = 0; k < alpha.data.length; k += 4) alpha.data[k + 3] = alpha.data[k]
              src.putImageData(alpha, 0, 0)
              f.externalMatte = src.canvas
            }
            const raw = await decode(images[i])
            const { x, y, w, h } = f.frame
            const video = canvas(w, h)
            video.drawImage(raw, x, y, w, h, 0, 0, w, h)
            pixels.push(paint(video.canvas, f, cameras[i], null, opt))
          }
          const encoded = encode(pixels, opt)
          const bytes = new Uint8Array(await encoded.blob.arrayBuffer())
          let binary = ''
          for (let j = 0; j < bytes.length; j += 32768)
            binary += String.fromCharCode(...bytes.subarray(j, j + 32768))
          return { file: btoa(binary), ms, adjusted }
        },
        { record, images, masks, mode },
      )
      fs.writeFileSync(folder + '/' + mode + '.gif', Buffer.from(result.file, 'base64'))
      console.log(n, mode, result.ms, result.adjusted)
    }
  }
} finally {
  await browser.close()
}
