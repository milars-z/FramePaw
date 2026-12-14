import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const url = process.env.FRAMEPAW_URL || 'http://127.0.0.1:8768/'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
fs.mkdirSync('.cache', { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
  page.setDefaultTimeout(60000)
  const problems = [],
    requests = []
  page.on('pageerror', (e) => {
    console.error(e.message)
    problems.push(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('ERR_FILE_NOT_FOUND'))
      console.log(m.text().slice(0, 120))
  })
  await page.route('**/*', (route) => {
    const r = route.request()
    if (!r.url().startsWith(url) || r.method() !== 'GET') {
      problems.push(r.method())
      return route.abort()
    }
    requests.push(r.url().slice(url.length))
    return route.continue()
  })
  const shot = async (name) =>
    page.screenshot({ path: '.cache/' + name + '.jpg', type: 'jpeg', quality: 80, fullPage: true })
  const wait = async (id) => {
    await page
      .locator('#' + id + ':visible,#error:visible')
      .first()
      .waitFor()
    if (await page.isVisible('#error')) throw Error(await page.innerText('#error'))
  }
  await page.goto(url)
  await shot('home')
  for (const [name, bg] of [
    ['duo', 'still'],
    ['solo', 'clear'],
  ]) {
    const now = Date.now()
    if (name === 'duo') await page.click('[data-demo=duo]')
    else await page.setInputFiles('#file', 'public/solo.mp4')
    await wait('editor')
    await page.waitForTimeout(350)
    console.log(
      name,
      Date.now() - now,
      'ms',
      await page.innerText('#targets'),
      await page.innerText('#hint'),
    )
    await shot(name)
    const labels = page.locator('#targets button.on')
    assert.equal(await labels.count(), name === 'duo' ? 2 : 1)
    assert(
      await page.evaluate(() =>
        Array.from(
          document.querySelector('#mask').getContext('2d').getImageData(0, 0, 512, 512).data,
        ).some((x) => x > 0),
      ),
    )
    if (name === 'duo') {
      await labels.first().click()
      await page.locator('#targets button:not(.on)').first().click()
    }
    await page.selectOption('#bg', bg)
    if (!(await page.isVisible('#fps'))) await page.click('aside summary')
    // Exact cadence check. Default edge trimming is tested independently.
    await page.selectOption('#occlusion','keep')
    await page.selectOption('#fps', '8')
    await page.fill('#caption', name === 'duo' ? '一起上！' : '看我！')
    await page.click('#make')
    await wait('result')
    console.log(await page.innerText('#summary'), Date.now() - now, 'ms')
    await shot(name + '-result')
    assert(
      await page.evaluate(
        () =>
          !document.querySelector('video').getAttribute('src') &&
          !document.querySelector('#file').files.length &&
          !document.querySelector('#caption').value,
      ),
    )
    const output = await page.locator('#save').getAttribute('href')
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save')])
    await download.saveAs('.cache/' + name + '.gif')
    await page.click('#clear')
    assert(
      await page.evaluate(
        (url) =>
          new Promise((r) => {
            const img = new Image()
            img.onerror = () => r(true)
            img.onload = () => r(false)
            img.src = url
          }),
        output,
      ),
    )
    const check = await page.evaluate(
      async (data) => {
        const decoder = new ImageDecoder({ data: new Uint8Array(data), type: 'image/gif' })
        await decoder.tracks.ready
        const count = decoder.tracks.selectedTrack.frameCount
        const ctx = new OffscreenCanvas(360, 360).getContext('2d', { willReadFrequently: true })
        const hashes = new Set(),
          corners = new Set()
        for (let i = 0; i < count; i++) {
          const { image } = await decoder.decode({ frameIndex: i })
          ctx.clearRect(0, 0, 360, 360)
          ctx.drawImage(image, 0, 0)
          image.close()
          const a = ctx.getImageData(0, 0, 360, 360).data
          hashes.add(a.reduce((h, v) => Math.imul(h ^ v, 16777619), 13))
          corners.add(a.slice(0, 4).join(','))
        }
        decoder.close()
        return { count, unique: hashes.size, corners: [...corners] }
      },
      [...fs.readFileSync('.cache/' + name + '.gif')],
    )
    console.log(check)
    assert.equal(check.count, name === 'duo' ? 24 : 20)
    assert(check.unique > check.count * 0.75)
    assert.equal(check.corners.length, 1)
    assert(check.corners[0].endsWith(bg === 'clear' ? ',0' : ',255'))
  }
  await page.setInputFiles('#file', 'public/duo.mp4')
  await page.click('#cancel')
  await wait('start')
  assert(
    await page.evaluate(
      async () =>
        !(await indexedDB.databases()).length &&
        !localStorage.length &&
        !sessionStorage.length &&
        !(await caches.keys()).length,
    ),
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('mobile')
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  assert(!requests.some(name => name.startsWith('cutie-')), 'ordinary exports loaded Cutie')
  assert.deepEqual(problems, [])
  console.log('GET only', Array.from(new Set(requests)))
} finally {
  await browser.close()
}
