import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const p = await browser.newPage({ viewport: { width: 1230, height: 900 } })
  const problems = []
  p.on('pageerror', (e) => problems.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) problems.push(r.url())
  })
  await p.goto(pathToFileURL(process.argv[2] || '.cache/compare51/index.html').href)
  await p.waitForFunction(
    () =>
      document.querySelectorAll('video').length === 5 &&
      [...document.querySelectorAll('video')].every((v) => v.readyState >= 2),
  )
  assert.equal(
    await p.evaluate(() => [...document.images].filter((i) => i.naturalWidth === 360).length),
    18,
  )
  await p.locator('[aria-pressed]').first().click()
  assert.equal(await p.locator('figure div:visible').count(), 2)
  await p.locator('.play').first().click()
  await p.waitForFunction(() => document.querySelector('video').currentTime > 1)
  await p.click('#reveal')
  assert.equal(await p.locator('figure div:visible').count(), 10)
  await p.screenshot({ path: '.cache/compare51.jpg', quality: 80 })
  await p.setViewportSize({ width: 390, height: 844 })
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
  const [file] = await Promise.all([p.waitForEvent('download'), p.click('#save')])
  const result = JSON.parse(fs.readFileSync(await file.path(), 'utf8'))
  assert.equal(result.length, 1)
  assert.equal(result[0].revealedBeforeChoice, false)
  await p.reload()
  assert.equal(await p.locator('[aria-pressed=true]').count(), 0)
  assert.deepEqual(problems, [])
  console.log('5 videos, 18 GIFs, reveal, replay, export and refresh OK')
} finally {
  await browser.close()
}
