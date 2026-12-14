import test from 'node:test'
import assert from 'node:assert/strict'
import { track, preview, interaction, match, clips } from '../src/tracks.js'
const pet = (x, p = 0, score = 0.85) => ({
  x,
  y: 100,
  w: 84,
  h: 80,
  kind: 15,
  score,
  area: 80,
  sharp: 5,
  label: '猫',
  mask: new Uint8Array(4096),
  hist: p ? [0, 1] : [1, 0],
})
const frame = (t, ...objects) => ({ t, objects, thumb: Array(64).fill(15) })
test('two pets keep their IDs through changing order and a weak detection', () => {
  const a = [
    frame(0, pet(20), pet(170, 1)),
    frame(0.25, pet(130, 1), pet(55, 0, 0.19)),
    frame(0.5, pet(92, 1), pet(99)),
  ]
  assert.equal(track(a, 0.3), 2)
  assert.equal(a[1].objects[1].track, 1)
  assert.equal(a[2].objects[0].track, 2)
  assert.equal(a[2].objects[1].track, 1)
  assert(interaction(a[2], a[1]) > interaction(a[0]))
  assert.equal(clips(a, 0.75)[0].close, true)
  assert.equal(preview(a, 0.125).pets[0].dx, 17.5)
})
test('human and a weak tail cannot create a new pet', () => {
  const a = frame(0, { ...pet(32), kind: 0 }, pet(120), { ...pet(16, 1, 0.34), area: 13 })
  assert.equal(track([a], 0.3), 1)
  assert.equal(a.pets[0].x, 120)
})
test('cut boundaries split tracks and stop interpolation', () => {
  const a = [frame(0, pet(12)), frame(0.25, pet(16)), frame(0.5, pet(17)), frame(0.75, pet(18))]
  a[2].thumb.fill(200)
  a[3].thumb.fill(200)
  assert.equal(track(a, 0.3), 2)
  assert.equal(preview(a, 0.36).pets[0].dx, undefined)
  const result = clips(a, 0.95)
  assert.equal(result.length, 2)
  assert(result.every((c) => c.end <= 0.5 || c.start >= 0.5))
  assert.equal(clips(a.slice(0, 3), 0.75).length, 1) // Never pad a 250 ms shot across the cut.
})
test('one-to-one association does not clone an identity', () => {
  const b = [pet(101), pet(110)]
  match([{ ...pet(100), track: 9, t: 0 }], b, 0.2)
  assert.equal(b.filter((x) => x.track === 9).length, 1)
})
test('a continuous six-second action stays in one candidate', () => {
  const a = Array.from({ length: 24 }, (_, i) => frame(i / 4, pet(40 + i * 3)))
  track(a, 0.3)
  assert.deepEqual(clips(a, 6).map((c) => [c.start, c.end]), [[0, 6]])
})
test('a brief same-pet dropout does not split the action; a different pet does', () => {
  const same = [frame(0, pet(40)), frame(.25, pet(40)), frame(.5), frame(.75, pet(42)), frame(1, pet(42))]
  track(same, 0.3)
  assert.equal(clips(same, 1.25).length, 1)
  const different = [frame(0, pet(40)), frame(.25, pet(40)), frame(.5), frame(.75, pet(360)), frame(1, pet(360))]
  track(different, 0.3)
  assert.equal(clips(different, 1.25).length, 2)
})
test('long takes have bounded windows and seek a quieter seam', () => {
  const a = Array.from({ length: 48 }, (_, i) => frame(i / 4, pet(i >= 25 && i <= 28 ? 80 : 55 + (i % 2) * 50)))
  track(a, 0.3)
  const result = clips(a, 12).sort((a, b) => a.start - b.start)
  assert.equal(result.length, 2)
  assert.equal(result[0].end, result[1].start)
  assert(result.every((c) => c.end - c.start <= 8))
  assert(result[0].end >= 6.5 && result[0].end <= 6.75)
})
