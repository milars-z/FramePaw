// Opt-in E2E against a distribution built with the three Cutie graphs.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const url = process.env.FRAMEPAW_URL || 'http://127.0.0.1:8768/'
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: process.env.HIGH ? ['--force-high-performance-gpu'] : [],
})
try {
  const p = await browser.newPage()
  p.setDefaultTimeout(120000)
  const errors = [],
    graphs = new Set()
  let block = false,
    gpuFailure = false
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (r) => {
    const req = r.request()
    if (req.method() !== 'GET' || !req.url().startsWith(url)) {
      errors.push(req.method())
      return r.abort()
    }
    const file = req.url().slice(url.length)
    if (gpuFailure && file === 'ort.webgpu.min.mjs') return r.fulfill({ status: 404, body: 'missing' })
    if (file.startsWith('cutie-')) {
      graphs.add(file)
      if (block) return r.fulfill({ status: 404, body: 'missing' })
    }
    return r.continue()
  })
  await p.goto(url)
  for (const task of process.env.HIGH ? ['gpuFailure', 'success'] : ['cancel', 'missing', 'success']) {
    graphs.clear()
    gpuFailure = task === 'gpuFailure'
    block = task === 'missing'
    await p.setInputFiles('#file', 'public/solo.mp4')
    await p.waitForSelector('#editor')
    assert(!(await p.isChecked('#cutie')))
    await p.selectOption('#mode', 'framed')
    assert(!(await p.isVisible('#fine')))
    await p.selectOption('#mode', 'pet')
    await p.check('#cutie')
    assert.equal(graphs.size, 0)
    await p.click('#make')
    if (task === 'cancel') {
      await p.waitForFunction(() =>
        document.querySelector('#message').textContent.includes('Cutie 跟踪'),
      )
      await p.click('#cancel')
    } else {
      await p.waitForSelector('#result')
      const summary = await p.innerText('#summary')
      assert(summary.includes(block ? '整段已改用标准抠图' : 'Cutie 精细抠图'), summary)
      if (gpuFailure) assert(summary.includes('整段由 CPU 重算'), summary)
      if (process.env.HIGH && task === 'success') assert(summary.includes('帧 · WebGPU'), summary)
      assert.equal(graphs.size, block ? 1 : 3)
      await p.click('#again')
    }
    await p.waitForSelector('#start')
    assert(
      await p.evaluate(
        async () =>
          !document.querySelector('#video').getAttribute('src') &&
          !document.querySelector('#file').files.length &&
          !localStorage.length &&
          !sessionStorage.length &&
          !(await caches.keys()).length &&
          !(await indexedDB.databases()).length,
      ),
    )
    console.log(task, 'OK')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
