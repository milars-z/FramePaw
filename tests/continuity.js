import test from 'node:test'
import assert from 'node:assert/strict'
import { recoverShortGaps } from '../src/continuity.js'
const pet = (track, x, hist = [1, 0]) => {
  const mask = new Uint8Array(4096)
  for (let y = 13; y < 21; y++) mask.fill(255, y * 64 + Math.floor(x / 8), y * 64 + Math.floor(x / 8) + 8)
  return { track, x, y: 100, w: 64, h: 64, mask, hist, kind: 15, score: 0.8 }
}
const frame = (t, selected, shot = 0, detected = selected) => ({ t, selected, detected, shot })
test('warps a same-pet two-frame hole without dropping the other selected pet', () => {
  const other = pet(2, 300)
  const f = [frame(0, [pet(1, 80), other]), frame(.08, [other]), frame(.16, [other]), frame(.24, [pet(1, 104), other])]
  assert.equal(recoverShortGaps(f), 2)
  assert.deepEqual(f[1].selected.map((p) => p.track), [1, 2])
  assert.equal(f[1].selected[0].x, 88)
  assert.notDeepEqual(f[1].selected[0].mask, f[0].selected[0].mask)
  assert.equal(f[2].selected[0].x, 96)
})
test('never fills across a cut, long absence, large jump, incompatible colour, or overlapping animal', () => {
  const variants = [
    [frame(0, [pet(1, 80)]), frame(.08, []), frame(.16, [pet(1, 80)], 1)],
    [frame(0, [pet(1, 80)]), frame(.15, []), frame(.3, [pet(1, 80)])],
    [frame(0, [pet(1, 80)]), frame(.08, []), frame(.16, [pet(1, 160)])],
    [frame(0, [pet(1, 80)]), frame(.08, []), frame(.16, [pet(1, 80, [0, 1])])],
    [frame(0, [pet(1, 80)]), frame(.08, [], 0, [pet(2, 90)]), frame(.16, [pet(1, 80)])],
  ]
  for (const f of variants) {
    assert.equal(recoverShortGaps(f), 0)
    assert.equal(f[1].selected.length, 0)
  }
})
