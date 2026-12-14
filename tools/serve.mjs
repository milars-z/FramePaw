import http from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { existsSync, unlinkSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { extname } from 'node:path'
const port = Number(process.env.PORT || 8768)
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
}
const url = 'http://127.0.0.1:' + port + '/'
const marker = '.stop-' + port
function show() {
  console.log('FramePaw ' + url)
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    const child = spawn('explorer.exe', [url], { detached: true, stdio: 'ignore', windowsHide: true })
    child.on('error', () => console.log('Open ' + url))
    child.unref()
  }
}
const server = http
  .createServer(async (req, res) => {
    const end = (status) => {
      res.writeHead(status)
      res.end()
    }
    if (!['GET', 'HEAD'].includes(req.method)) return end(405)
    const name = req.url === '/' ? 'index.html' : req.url.slice(1)
    if (!/^[a-zA-Z0-9][\w.-]*$/.test(name)) return end(404)
    try {
      const path = 'dist/' + name,
        size = (await stat(path)).size
      res.writeHead(200, {
        'Content-Type': types[extname(name)] || 'application/octet-stream',
        'Content-Length': size,
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(req.method === 'GET' ? await readFile(path) : null)
    } catch {
      if (!res.headersSent) end(404)
      else res.destroy()
    }
  })
  .on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? 'Port in use. Check ' + url + ' or set PORT.' : err.message)
    process.exitCode = 1
  })
  .listen(port, '127.0.0.1', () => {
    if (existsSync(marker)) unlinkSync(marker)
    show()
    // Local file signal only. There is no network shutdown endpoint.
    setInterval(() => {
      if (!existsSync(marker)) return
      unlinkSync(marker)
      server.close()
    }, 700).unref()
  })
