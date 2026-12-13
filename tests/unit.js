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
  const a = [frame(0, pet(12)), frame(0.25, pet(16)), frame(0.5, pet(17))]
  a[2].thumb.fill(200)
  assert.equal(track(a, 0.3), 2)
  assert.equal(preview(a, 0.36).pets[0].dx, undefined)
  assert.equal(clips(a, 0.75).length, 2)
})
test('one-to-one association does not clone an identity', () => {
  const b = [pet(101), pet(110)]
  match([{ ...pet(100), track: 9, t: 0 }], b, 0.2)
  assert.equal(b.filter((x) => x.track === 9).length, 1)
})
