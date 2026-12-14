import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
const b = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 820 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('requestfailed', (r) => {
    if (r.resourceType() !== 'media' || !r.url().startsWith('file:')) errors.push(r.url())
  })
  await p.goto(pathToFileURL(process.argv[2] || '.cache/masks52/index.html').href)
  await p.waitForFunction(
    () =>
      document.querySelectorAll('article').length === 5 &&
      [...document.images].every((i) => i.complete && i.naturalWidth === 360),
  )
  const first = p.locator('article').first()
  await first.locator('button').nth(1).click()
  assert.equal(await p.locator('figure i:visible').count(), 4)
  assert.equal(await first.locator('input').inputValue(), '22')
  await first.locator('figure i').evaluateAll((els) =>
    Promise.all(
      els.map(async (el) => {
        const im = new Image()
        im.src = getComputedStyle(el).backgroundImage.slice(5, -2)
        await im.decode()
        if (im.naturalWidth !== 216 * 27) throw Error('bad strip')
      }),
    ),
  )
  await p.screenshot({ path: '.cache/masks52.jpg', quality: 83 })
  await first.locator('button').first().click()
  await first.locator('summary').click()
  await first.locator('button').last().click()
  await p.waitForFunction(() => document.querySelector('video').currentTime > 6.3)
  await p.setViewportSize({ width: 390, height: 850 })
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
  // Chrome aborts metadata range reads while seeking. Decode all five sources directly.
  await p.evaluate(async () => {
    const videos = [...document.querySelectorAll('video')]
    for (const v of videos) {
      v.pause()
      await new Promise((ok, fail) => {
        v.onseeked = () => (v.readyState >= 2 && !v.error ? ok() : fail(Error('Video decode')))
        v.onerror = () => fail(Error('Source error'))
        v.currentTime = 1
      })
    }
  })
  assert.deepEqual(errors, [])
  console.log('5 comparisons, synchronized frame view, source playback and mobile width OK')
  await p.goto(process.env.FRAMEPAW_URL || 'http://127.0.0.1:8770/')
  await p.setInputFiles('#file', '.cache/compare51/5/video.mp4')
  await p.waitForSelector('#clips button', { timeout: 100000 })
  await p.selectOption('#view', 'face')
  await p.click('aside summary')
  await p.check('#hold')
  await p.click('#make')
  await p.waitForSelector('#result', { timeout: 90000 })
  assert((await p.innerText('#summary')).includes('0.12'))
  const [download] = await Promise.all([p.waitForEvent('download'), p.click('#save')])
  await download.saveAs('.cache/vos/5/face.gif')
  console.log('Face crop + peak hold OK')
} finally {
  await b.close()
}
