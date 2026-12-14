// Run on the two attributed demo clips only. Records counts, not source images.
import { chromium } from 'playwright-core'
const b = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const p = await b.newPage()
  await p.goto(process.env.FRAMEPAW_URL || 'http://127.0.0.1:8768/')
  const counts = await p.evaluate(async () => {
    const { track } = await import('./tracks.js')
    const worker = new Worker('./infer.js', { type: 'module' })
    const table = []
    for (const name of ['solo', 'duo']) {
      const v = document.createElement('video'),
        frames = []
      const src = URL.createObjectURL(await (await fetch('./' + name + '.mp4')).blob())
      v.muted = true
      v.src = src
      await new Promise((resolve) => (v.onloadeddata = resolve))
      for (let i = 0; i < Math.round(v.duration * 4); i++) {
        const t = i / 4
        v.currentTime = t
        await new Promise((resolve) => (v.onseeked = resolve))
        const bitmap = await createImageBitmap(v)
        const f = await new Promise((resolve) => {
          worker.onmessage = (e) => resolve(e.data)
          worker.postMessage({ bitmap, face: true }, [bitmap])
        })
        if (f.error) throw Error(f.error)
        frames.push({ ...f, t })
      }
      const ids = track(frames, 0.3)
      table.push({
        name,
        ids,
        frames: frames.map((f) => f.pets.map((a) => a.label + a.track).join('/')).join(' '),
      })
      v.removeAttribute('src')
      v.load()
      URL.revokeObjectURL(src)
    }
    worker.terminate()
    return table
  })
  console.table(counts)
} finally {
  await b.close()
}
