// Optional, isolated local CLI. No listening port, uploads, or intermediate image files.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const [mode, file, dest] = process.argv.slice(2)
if (!['sam', 'cutie'].includes(mode) || !file || !dest?.toLowerCase().endsWith('.gif'))
  throw Error('Usage: node tools/hq.mjs cutie|sam input.mp4 output.gif')
if (fs.existsSync(dest)) throw Error('Use a new output path.')
const origin = 'http://127.0.0.1:18770/'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
let child
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  page.setDefaultTimeout(1200000)
  page.on('pageerror', (e) => console.error(e.message))
  page.on('requestfailed', (r) => console.error('Failed', r.url().slice(0, 80)))
  if (process.env.FRAMEPAW_DEBUG) {
    page.on('console', (m) => console.log(m.text().slice(0, 170)))
    page.on('response', (r) => console.log(r.status(), r.url().slice(0, 80)))
  }
  await page.context().route('**/*', (r) => {
    const u = r.request().url()
    if (!u.startsWith(origin) || r.request().method() !== 'GET') return r.abort()
    const name = u.slice(origin.length) || 'index.html'
    if (!/^[\w.-]+$/.test(name)) return r.abort()
    const local = name === 'engine.js' ? 'tools/engine.js' : path.join('dist', name)
    if (!fs.existsSync(local)) return r.fulfill({ status: 404 })
    return r.fulfill({ path: local, contentType: /\.m?js$/.test(name) ? 'text/javascript' : undefined })
  })
  await page.exposeFunction(
    'propagate',
    (payload) =>
      new Promise((resolve, reject) => {
        console.log(mode, payload.images.length, 'frames')
        child = spawn(process.env.FRAMEPAW_PYTHON || 'python', ['tools/local_vos.py', mode], {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'inherit'],
          env: { ...process.env, PYTHONPATH: path.resolve('.cache/vos/core') },
        })
        const chunks = []
        child.stdout.on('data', (chunk) => chunks.push(chunk))
        child.stdin.on('error', reject)
        child.on('error', reject)
        child.on('close', (code) => {
          if (code !== 0) return reject(Error('Local tracker failed. Check docs/temporal.md.'))
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString()))
          } catch (e) {
            reject(e)
          }
        })
        child.stdin.end(JSON.stringify(payload))
      }),
  )
  await page.goto(origin)
  await page.waitForFunction(
    () => typeof document.getElementById('file')?.onchange === 'function',
    null,
    { timeout: 8000 },
  )
  await page.setInputFiles('#file', file)
  await page.locator('#editor:visible,#error:visible').first().waitFor()
  if (await page.isVisible('#error')) throw Error(await page.innerText('#error'))
  if (await page.isDisabled('#make')) throw Error('No suitable clip found.')
  console.log(await page.innerText('#reason'))
  page.setDefaultTimeout(1200000)
  await page.click('#make')
  await page.locator('#result:visible,#error:visible').first().waitFor()
  if (await page.isVisible('#error')) throw Error(await page.innerText('#error'))
  const bytes = await page.evaluate(async () => {
    const b = await (await fetch(document.getElementById('save').href)).blob()
    return new Promise((resolve) => {
      const r = new FileReader()
      r.onload = () => resolve(r.result.split(',')[1])
      r.readAsDataURL(b)
    })
  })
  fs.writeFileSync(dest, Buffer.from(bytes, 'base64'), { flag: 'wx' })
  console.log(await page.innerText('#summary'))
} finally {
  if (child && child.exitCode === null) child.kill()
  await browser.close()
}
