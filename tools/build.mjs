import {
  statSync,
  readdirSync,
  copyFileSync,
  mkdirSync,
  existsSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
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

const precision = process.env.CUTIE_PACK || 'int8'
const choices = ['int8', 'mixed', 'fp16', 'fp32']
if (!choices.includes(precision)) throw Error('Unknown CUTIE_PACK')
const graphs = (type) =>
  ['image', 'write', 'read'].map(
    (part) => 'cutie-' + (type === 'fp32' ? '' : type + '-') + part + '.onnx',
  )
const ready = (type) => graphs(type).every((f) => existsSync('public/' + f))
const selected = ready(precision) ? precision : !process.env.CUTIE_PACK && ready('fp32') ? 'fp32' : null
if (!selected && process.env.CUTIE_PACK) throw Error('Missing Cutie models for ' + precision)
const files = selected ? graphs(selected) : []
const gpuFiles = [
  'ort.webgpu.min.mjs',
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
]
for (const name of choices.flatMap(graphs)) {
  if (files.includes(name)) copyFileSync('public/' + name, 'dist/' + name)
  else rmSync('dist/' + name, { force: true })
}
for (const name of [...gpuFiles, 'cutie-license.txt']) {
  if (selected)
    copyFileSync(
      (name.endsWith('.txt') ? 'docs/' : 'node_modules/onnxruntime-web/dist/') + name,
      'dist/' + name,
    )
  else rmSync('dist/' + name, { force: true })
}
const bytes = files.reduce((sum, f) => sum + statSync('public/' + f).size, 0)
writeFileSync(
  'dist/features.js',
  [
    'export const cutieAvailable = ' + !!selected,
    'export const cutieMiB = ' + Math.round(bytes / 1048576),
    'export const cutiePack = ' + JSON.stringify(selected),
    '',
  ].join('\n'),
)
console.log('Cutie Web:', selected || 'not bundled', bytes, 'bytes')
