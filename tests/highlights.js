import test from 'node:test'
import assert from 'node:assert/strict'
import { features, compare, between } from '../src/signals.js'
import { highlights, rankCuts, sampleTimes } from '../src/highlights.js'
import { competingMask, maskRisk } from '../src/foreground.js'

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

test('a second detection in just two frames cannot claim an interaction', () => {
  const frames = Array.from({ length: 20 }, (_, i) => ({
    t: i / 4,
    shot: 0,
    pets: [animal(1), ...([8, 9].includes(i) ? [animal(2, i === 8 ? 295 : 189)] : [])],
  }))
  assert(highlights(frames, 5).top.every((c) => c.kind !== 'pair'))
})
test('camera translation alone is not an approach', () => {
  const frames = Array.from({ length: 20 }, (_, i) => ({
    t: i / 4,
    shot: 0,
    pets: [animal(1, 20 + 9 * i), animal(2, 130 + 9 * i)],
  }))
  assert(highlights(frames, 5).top.every((c) => c.kind !== 'pair'))
})
test('a sustained tilt is detected, a one-frame anchor jump is ignored', () => {
  const frames = Array.from({ length: 20 }, (_, i) => ({ t: i / 4, shot: 0, pets: [animal(1)] }))
  const rotated = { ...blank, points: { ...pts, r: { x: 173, y: 181 } } }
  frames[10].pets[0].signal = rotated
  assert(highlights(frames, 5).top.every((c) => c.reason !== '歪头动作'))
  for (const f of frames.slice(10)) f.pets[0].signal = rotated
  assert.equal(highlights(frames, 5).top[0].reason, '歪头动作')
})
test('sustained pair approach and separation is distinct from sharing a frame', () => {
  const frames = Array.from({ length: 24 }, (_, i) => ({
    t: i / 4,
    shot: 0,
    pets: [animal(1), animal(2, Math.min(362, 200 + Math.abs(i - 12) * 54))],
  }))
  const [cut] = highlights(frames, 6).top
  assert.equal(cut.kind, 'pair')
  assert.equal(cut.reason, '靠近又分开')
  assert.equal(cut.coverage, 1)
})
test('the winning evidence owns the time stamp, including between analysis samples', () => {
  const frames = Array.from({ length: 24 }, (_, i) => {
    const pets = [animal(1)]
    return { t: i / 4, shot: 0, objects: pets, pets }
  })
  Object.assign(frames[11].pets[0], { midIndex: 0, mid: { eye: 0.96, mouth: 0, ear: 0 } })
  const [cut] = highlights(frames, 6).top
  assert.equal(cut.peak, 2.625)
  for (const fps of [5, 8, 12, 24]) {
    const count = Math.round((cut.end - cut.start) * fps)
    const times = sampleTimes(cut.start, cut.end, count, cut.peak)
    assert(times.includes(cut.peak))
    assert.equal(times.length, count)
    assert(times.every((t, i) => t >= cut.start && t < cut.end && (!i || t > times[i - 1])))
  }
  assert.deepEqual(sampleTimes(1, 2, 4, NaN), [1, 1.25, 1.5, 1.75])
})
test('preference reranks without persistence, alternatives avoid duplicates', () => {
  const cuts = [
    { start: 0, end: 2, best: 1, kind: 'face', reason: '眼周变化' },
    { start: 2, end: 4, best: 0.92, kind: 'face', reason: '眼周变化' },
    { start: 4, end: 6, best: 0.8, kind: 'pair', reason: '爪部靠近' },
    { start: 4.5, end: 6.5, best: 0.79, kind: 'pair', reason: '双宠靠近' },
  ]
  assert.deepEqual(
    rankCuts(cuts, 'pair').map((c) => c.start),
    [4, 0, 2],
  )
  assert.deepEqual(
    rankCuts(cuts).map((c) => c.start),
    [0, 4, 2],
  )
})

test('show a scene suggestion only when appropriate and flag overlapping people first', () => {
  const selected = new Set([1, 2])
  const a = animal(1),
    b = animal(2, 230)
  const first = { pets: [a, b] }
  assert.equal(maskRisk([first, first], selected), '')
  assert.equal(maskRisk([first, { pets: [a] }], selected), 'gap')
  assert.equal(maskRisk([first, { pets: [a, { ...b, area: b.area * 2 }] }], selected), 'edge')
  assert.equal(maskRisk([{ pets: [a, animal(2, 365)] }], selected), 'space')
  assert.equal(maskRisk([{ pets: [a], objects: [{ ...a, kind: 0 }] }], selected), 'person')
  assert.equal(maskRisk([first], new Set()), '')
})
