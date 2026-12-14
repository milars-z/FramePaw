import { preview } from '../src/tracks.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stabilize, holdIndex } from '../src/temporal.js'
function frame(i, w = 12, id = 1, x = 18, shot = 1) {
  const mask = new Uint8Array(4096)
  for (let y = 15; y < 27; y++) mask.fill(255, 64 * y + x, 64 * y + x + w)
  return {
    t: i / 12,
    shot,
    objects: [],
    selected: [{ kind: 15, track: id, x: 8 * x, y: 120, w: 8 * w, h: 96, mask, area: w * 12 }],
  }
}
const area = (f) => f.stableMask.filter((v) => v >= 128).length
test('a one-frame expansion and collapse cannot double or halve the subject', () => {
  const frames = [12, 12, 12, 31, 12, 5, 12, 12].map((w, i) => frame(i, w))
  assert(stabilize(frames) >= 2)
  for (const f of frames) assert(area(f) > 115 && area(f) < 175)
})
test('a sustained merge does not swallow a static bed', () => {
  const frames = Array.from({ length: 13 }, (_, i) => frame(i, i < 3 ? 12 : 40))
  stabilize(frames)
  assert(frames.every((f) => area(f) <= 160))
})
test('gradual zoom and motion survive stabilization', () => {
  const frames = Array.from({ length: 10 }, (_, i) => frame(i, 12 + i, 1, 18 + i))
  stabilize(frames)
  assert(area(frames.at(-1)) > area(frames[0]) * 1.4)
  assert.equal(frames.at(-1).stableMask[64 * 20 + 18], 0)
})
test('cuts, changes of identity and exits clear temporal state', () => {
  const frames = [
    frame(0),
    frame(1, 25, 1, 18, 2),
    frame(2, 10, 2, 18, 2),
    { ...frame(3), selected: [] },
    frame(4, 20),
  ]
  stabilize(frames)
  assert.deepEqual(frames.map(area), [144, 300, 120, 0, 240])
})
test('the next shot never alters the end of the current one', () => {
  const frames = [frame(0), frame(1), frame(2, 37, 1, 18, 2)]
  stabilize(frames)
  assert.equal(area(frames[1]), 144)
})
test('motion compensation can follow movement on a coloured grid without dragging the previous frame', () => {
  const frames = [frame(0), frame(1, 12, 1, 21), frame(2, 12, 1, 24)]
  for (const f of frames)
    f.rgb = Uint8Array.from({ length: 4096 * 4 }, (_, i) => f.selected[0].mask[i >> 2])
  stabilize(frames)
  assert(frames[1].stableMask[20 * 64 + 32] >= 128)
  assert(frames[1].stableMask[20 * 64 + 18] < 128)
})
test('hold applies to the closest surviving frame only', () => {
  assert.equal(holdIndex([{ t: 1 }, { t: 1.125 }, { t: 1.25 }], 1.14), 1)
  assert.equal(holdIndex([{ t: 1 }], NaN), -1)
})

test('editor clips an isolated expansion without changing raw observations', () => {
  const frames = [12, 33, 12].map((w, i) => {
    const f = frame(i, w)
    return { ...f, pets: f.selected }
  })
  assert.equal(preview(frames, 1 / 12).pets[0].mask.filter((v) => v > 127).length, 144)
  assert.equal(frames[1].pets[0].mask.filter((v) => v > 127).length, 396)
})

test('an uncertain human extension is clipped only when the same pet is confirmed on both sides', () => {
  const frames = [frame(0), frame(1), frame(2)]
  for (const [i, f] of frames.entries()) {
    f.selected[0].score = 0.61
    f.rgb = new Uint8Array(4096 * 4)
    const h = frame(i, i === 1 ? 16 : 8, 1, 10).selected[0]
    f.objects = [{ ...h, kind: 0, score: i === 1 ? 0.4 : 0.34 }]
  }
  const f = frames[1],
    h = f.objects[0]
  stabilize(frames)
  const corrected = f.personEdges.get(h)
  assert.equal(corrected[20 * 64 + 14], 255)
  assert.equal(corrected[20 * 64 + 22], 0)
  assert.equal(h.mask[20 * 64 + 22], 255)
  frames[2].shot = 2
  stabilize(frames)
  assert.equal(f.personEdges, undefined)
  frames[2].shot = 1
  h.score = 0.8
  stabilize(frames)
  assert.equal(f.personEdges, undefined)
})
