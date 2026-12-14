import { readdirSync, copyFileSync, mkdirSync, existsSync, writeFileSync, rmSync } from 'node:fs'
mkdirSync('dist', { recursive: true })
const extras = ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']
for (const f of extras) copyFileSync('node_modules/onnxruntime-web/dist/' + f, 'dist/' + f)
copyFileSync('node_modules/gifenc/dist/gifenc.esm.js', 'dist/gifenc.js')
copyFileSync('node_modules/gifenc/LICENSE.md', 'dist/gifenc-license.txt')
for (const f of [
  'pet.onnx',
  'pose.onnx',
  'cat9.onnx',
  'cat.json',
  'paw.svg',
  'duo.mp4',
  'duo.jpg',
  'solo.mp4',
  'solo.jpg',
  'wave.png',
  'peek.png',
]) {
  if (!existsSync('public/' + f)) throw Error('Missing ' + f + '. See README / npm run model.')
  copyFileSync('public/' + f, 'dist/' + f)
}
for (const f of [
  'LICENSE',
  'tools/cat.xml',
  'docs/NOTICE.txt',
  'docs/ort-license.txt',
  'docs/ort-third-party.txt',
]) {
  if (existsSync(f)) copyFileSync(f, 'dist/' + f.split('/').at(-1))
}
for (const f of readdirSync('src')) copyFileSync('src/' + f, 'dist/' + f)

const graphs = ['cutie-image.onnx', 'cutie-write.onnx', 'cutie-read.onnx']
const cutie = graphs.every((name) => existsSync('public/' + name))
for (const name of [...graphs, 'cutie-license.txt']) {
  const from = name.endsWith('.txt') ? 'docs/' : 'public/'
  if (cutie) copyFileSync(from + name, 'dist/' + name)
  else rmSync('dist/' + name, { force: true })
}
writeFileSync('dist/features.js', 'export const cutieAvailable = ' + cutie + '\n')
console.log('Cutie Web:', cutie ? 'enabled' : 'not bundled')
