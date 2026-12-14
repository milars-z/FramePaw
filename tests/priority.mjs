import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const url = process.env.FRAMEPAW_URL || 'http://127.0.0.1:8768/'
const b = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } })
  const requests = []
  p.on('request', (req) => requests.push(req.url()))
  p.setDefaultTimeout(90000)
  await p.goto(url)
  await p.setInputFiles('#file', '.cache/newtest/1.mp4')
  const first = p.locator('#clips > button').first()
  await first.waitFor()
  assert.equal(await p.locator('#clips canvas').count(), 3)
  assert.equal(await first.getAttribute('data-kind'), 'pair')
  await p.selectOption('#priority', 'face')
  assert.equal(await first.getAttribute('data-kind'), 'face')
  await p.selectOption('#priority', 'pair')
  assert.equal(await first.getAttribute('data-kind'), 'pair')
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
  assert(requests.every((u) => u.startsWith('blob:') || u.startsWith(url)))
  const n = requests.length
  await p.selectOption('#priority', 'auto')
  assert.equal(requests.length, n)
  assert(await p.isVisible('#risk'))
  assert.equal(await p.inputValue('#mode'), 'pet')
  await p.click('#useScene')
  assert.equal(await p.inputValue('#mode'), 'framed')
  assert(await p.isHidden('#risk'))
  assert(await p.isDisabled('#bg'))
  await p.click('#clear')
  assert.equal(await p.inputValue('#priority'), 'auto')
  assert.equal(await p.locator('#clips canvas').count(), 0)
  console.log('Re-ranking and release OK')
} finally {
  await b.close()
}
