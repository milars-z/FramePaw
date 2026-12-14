// Local benchmark only. Record the browser's exact decoded frames and prompts on public examples.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const url = process.env.FRAMEPAW_URL || 'http://127.0.0.1:8769/'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  for (const n of [1, 3, 5, 4, 2]) {
    const root = '.cache/compare51/' + n,
      dest = '.cache/vos/' + n
    fs.mkdirSync(dest, { recursive: true })
    const p = await browser.newPage()
    p.setDefaultTimeout(240000)
    await p.route('**/*', async (r) => {
      assert(r.request().url().startsWith(url) && r.request().method() === 'GET')
      if (!r.request().url().endsWith('/app.js')) return r.continue()
      const response = await r.fetch()
      const body = (await response.text())
        .replace(
          'work.push(f)',
          'f.png=capture(video,f.frame).canvas.toDataURL();f.rgb=captureOcclusionGrid(video,f.frame);work.push(f)',
        )
        .replace('const pixels = []', 'window.bench={kept,cams,opt};const pixels = []')
      await r.fulfill({ response, body })
    })
    await p.goto(url)
    await p.setInputFiles('#file', root + '/video.mp4')
    await p.waitForSelector('#clips>button')
    const old = JSON.parse(fs.readFileSync(root + '/top.json'))
    assert.equal(await p.inputValue('#from'), old.choices[0].start)
    assert.equal(await p.inputValue('#to'), old.choices[0].end)
    await p.click('#make')
    await p.waitForSelector('#result')
    const data = await p.evaluate(() =>
      JSON.stringify(window.bench, (k, v) =>
        k === 'preview' || k === 'signal' || k === 'detected'
          ? undefined
          : ArrayBuffer.isView(v)
            ? Array.from(v)
            : v,
      ),
    )
    const record = JSON.parse(data)
    record.kept.forEach((f, i) => {
      fs.writeFileSync(dest + '/' + i + '.png', Buffer.from(f.png.split(',')[1], 'base64'))
      delete f.png
    })
    fs.writeFileSync(dest + '/input.json', JSON.stringify(record))
    console.log(n, record.kept.length)
    await p.close()
  }
} finally {
  await browser.close()
}
