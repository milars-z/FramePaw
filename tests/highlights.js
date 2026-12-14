import test from 'node:test'
import assert from 'node:assert/strict'
import { features, compare, between } from '../src/signals.js'
import { highlights } from '../src/highlights.js'
import { competingMask } from '../src/foreground.js'

const pts = {
  l: { x: 120, y: 150 },
  r: { x: 180, y: 150 },
  mouth: { x: 150, y: 205 },
  ears: [
    { x: 98, y: 88 },
    { x: 208, y: 88 },
  ],
  source: 'cat9',
}
function image(part, add = 0) {
  const rgb = new Uint8ClampedArray(512 * 512 * 4).fill(142 + add)
  for (const p of part) {
    for (let i = -11; i <= 11; i++)
      for (let j = -6; j < 6; j++)
        for (let c = 0; c < 3; c++) rgb[((p.y + j) * 512 + p.x + i) * 4 + c] = 28 + add
  }
  return rgb
}
const blank = features(image([]), pts)
for (const [region, markers] of [
  ['eye', [pts.l, pts.r]],
  ['ear', pts.ears],
  ['mouth', [pts.mouth]],
]) {
  test('isolated ' + region + ' texture is not lost to exposure normalization', () => {
    const changed = image(markers)
    const diff = compare(blank, features(changed, pts))
    assert(diff[region] > 0.3)
    assert.equal(diff[region], Math.max(...Object.values(diff)))
    assert(between(blank, blank, changed)[region] > 0.3)
  })
}
test('a uniform exposure shift and unreliable changes of scale are suppressed', () => {
  assert.deepEqual(compare(blank, features(image([], 50), pts)), { eye: 0, ear: 0, mouth: 0 })
  assert.equal(compare(blank, { ...blank, span: 9 }), null)
  assert.equal(compare(null, blank), null)
})
function animal(track, x = 100) {
  const mask = new Uint8Array(4096)
  for (let y = 14; y < 30; y++)
    mask.fill(255, 64 * y + Math.floor(x / 8), 64 * y + Math.floor(x / 8) + 14)
  return { mask, x, y: 110, w: 120, h: 135, track, area: 224, sharp: 8, score: 0.75, signal: blank }
}
test('the short reaction beats a long static lead-in, without crossing a cut', () => {
  const frames = Array.from({ length: 36 }, (_, i) => ({
    t: i / 4,
    shot: i < 20 ? 0 : 1,
    pets: [animal(1)],
  }))
  frames[26].pets[0].signal = features(image([pts.l, pts.r]), pts)
  const { top } = highlights(frames, 9)
  assert.equal(top[0].reason, '眼周变化')
  assert(top[0].start <= 6.5 && top[0].end > 6.5 && top[0].start >= 5)
  assert(top.every((c) => c.start >= 5 || c.end <= 5))
})
test('near noses and paws outrank two pets simply being visible', () => {
  const frames = Array.from({ length: 24 }, (_, i) => ({
    t: i / 4,
    shot: 0,
    pets: [animal(1), animal(2, i === 12 ? 203 : 345)],
  }))
  const [a, b] = frames[12].pets
  a.snout = { x: 193, y: 180 }
  b.snout = { x: 211, y: 178 }
  a.paws = [{ x: 210, y: 142 }]
  const { top } = highlights(frames, 6)
  assert.equal(top[0].reason, '鼻尖靠近')
  assert.equal(top[0].peak, 3)
  assert(top[0].start < 3 && top[0].end > 3)
})
test('no pets means no highlights', () =>
  assert.deepEqual(highlights([{ t: 0, shot: 0, pets: [] }], 2), { top: [], rest: [] }))
test('mask conflict guard protects duplicate pets while keeping real human occlusion', () => {
  const pet = animal(1)
  const human = { ...animal(2), kind: 0, score: 0.5 }
  assert(competingMask(human, [pet]))
  assert(!competingMask({ ...human, score: 0.92 }, [pet]))
  assert(!competingMask({ ...human, mask: animal(3, 176).mask }, [pet]))
  assert(!competingMask(human, [{ ...pet, recovered: true }]))
})
