// Use authorized evaluation files only. Explicit developer export, never called by the site.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
const url = process.env.FRAMEPAW_URL || 'http://127.0.0.1:8768/'
const names = process.argv.slice(2)
if (!names.length) throw Error('Pass paths to evaluation clips.')
const dest = '.cache/' + (process.env.BENCH_DIR || 'evaluation')
fs.mkdirSync(dest, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true,args:process.env.HIGH?['--force-high-performance-gpu']:[] })
try {
  for (const [i, file] of names.entries()) {
    const dir = dest + '/' + (i + 1)
    fs.mkdirSync(dir, { recursive: true })
    const p = await browser.newPage({ viewport: { width: 1360, height: 960 } })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.route('**/*', (r) => {
      const req = r.request()
      if (req.method() === 'GET' && req.url().startsWith(url)) return r.continue()
      errors.push(req.method())
      return r.abort()
    })
    p.setDefaultTimeout(360000)
    const t = Date.now()
    const meta = {
      input: path.basename(file),
      hash: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
      errors,
    }
    try {
      await p.goto(url)
      await p.setInputFiles('#file', file)
      await p.locator('#editor:visible,#error:visible').first().waitFor()
      if (await p.isVisible('#error')) throw Error(await p.innerText('#error'))
      const index = Number(process.env.BENCH_PICK || 1) - 1
      if (index) await p.locator('#clips>button').nth(index).click({ timeout: 3000 })
      meta.pick = index + 1
      await p.waitForTimeout(280)
      Object.assign(
        meta,
        await p.evaluate(() => ({
          choices: Array.from(document.querySelectorAll('#clips>button'), (b) => ({ ...b.dataset })),
          top: document.querySelector('#reason').textContent,
          enabled: !document.querySelector('#make').disabled,
          targets: [...document.querySelectorAll('#targets button.on')].map((el) => el.textContent),
          duration: document.querySelector('#video').duration,
          fps: +document.querySelector('#fps').value,
        })),
      )
      meta.analysisMs = Date.now() - t
      await p.check('#points')
      await p.screenshot({ path: dir + '/selection.jpg', quality: 85, fullPage: true })
      if (!meta.enabled) throw Error('No selection')
      if (process.env.BENCH_MODE) await p.selectOption('#mode', process.env.BENCH_MODE)
      if (process.env.BENCH_CUTIE) await p.check('#cutie', {timeout:5000})
      const generate=Date.now()
      await p.click('#make')
      await p.locator('#result:visible,#error:visible').first().waitFor()
      if (await p.isVisible('#error')) throw Error(await p.innerText('#error'))
      meta.generateMs = Date.now()-generate
      meta.totalMs = Date.now() - t
      meta.result = await p.innerText('#summary')
      if (process.env.BENCH_CUTIE && !meta.result.includes('Cutie 精细抠图')) errors.push('Cutie fallback')
      meta.actual = await p.locator('#save').evaluate((el) => ({ ...el.dataset }))
      const [download] = await Promise.all([p.waitForEvent('download'), p.click('#save')])
      await download.saveAs(dir + '/top.gif')
      if (await p.locator('video#video').getAttribute('src')) throw Error('source retained')
    } catch (e) {
      errors.push(e.message.slice(0, 160))
    } finally {
      await p.close()
      fs.writeFileSync(dir + '/summary.json', JSON.stringify(meta, null, 2))
      console.log(i + 1, meta.top, meta.targets, meta.result, meta.totalMs, errors)
    }
  }
} finally {
  await browser.close()
}
