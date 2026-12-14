import { competingMask } from './foreground.js'
import { petMatte } from './matte.js'
const N = 64,
  L = N * N
const area = (m) => m.reduce((s, v) => s + Number(v >= 128), 0)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
function union(f) {
  const out = new Uint8Array(L)
  for (const d of f.selected) {
    const { alpha } = petMatte(d)
    for (let i = 0; i < L; i++) out[i] = Math.max(out[i], alpha[i])
  }
  return out
}
// A backward block match on the 64x64 colour grid. Match local appearance before
// comparing masks: an ear or paw that moves is not a disappearing foreground.
function warp(mask, source, target, radius) {
  if (!source || !target) return mask
  const output = new Uint8Array(L)
  const shifts = [-65, -63, 0, 63, 65]
  for (let y = 1; y < 63; y++)
    for (let x = 1; x < 63; x++) {
      const p = y * N + x
      let best = Infinity,
        at = p
      for (let j = Math.max(-radius, 1 - y); j <= Math.min(radius, 62 - y); j++)
        for (let i = Math.max(-radius, 1 - x); i <= Math.min(radius, 62 - x); i++) {
          const q = p + 64 * j + i
          let cost = 12 * (i * i + j * j)
          for (const offset of shifts) {
            const a = 4 * (p + offset),
              b = 4 * (q + offset)
            cost +=
              Math.abs(target[a] - source[b]) +
              Math.abs(target[a + 1] - source[b + 1]) +
              Math.abs(target[a + 2] - source[b + 2])
            if (cost >= best) break
          }
          if (cost < best) {
            best = cost
            at = q
          }
        }
      output[p] = mask[at]
    }
  for (let i = 0; i < N; i++) {
    output[i] = mask[i]
    output[L - 1 - i] = mask[L - 1 - i]
    output[i * N] = mask[i * N]
    output[i * N + 63] = mask[i * N + 63]
  }
  return output
}
function spatial(m, p) {
  if (p < 64 || p >= L - 64 || p % 64 === 0 || p % 64 === 63) return m[p]
  return (4 * m[p] + m[p - 1] + m[p + 1] + m[p - 64] + m[p + 64]) / 8
}
function step(raw, prev, next, last, expected, limit, locked) {
  const size = area(raw)
  const ratio = size / Math.max(1, expected)
  const bad = ratio > 1.35 || ratio < 0.74
  const result = new Uint8Array(L)
  // Agreement in adjacent frames is stronger evidence than a single confident detection.
  // For a merged object, keep following the last accepted contour using current motion.
  const scores = new Float32Array(L)
  let seen = 0
  for (let p = 0; p < L; p++) {
    const a = spatial(prev, p),
      b = next ? spatial(next, p) : a
    const observed = raw[p]
    let s
    if (locked) s = 0.84 * a + 0.1 * observed + 0.06 * Math.min(a, b)
    else if (bad) s = 0.56 * a + 0.24 * b + 0.2 * observed
    else s = 0.38 * a + 0.38 * observed + 0.24 * b
    scores[p] = s
    if (s >= 128) seen++
  }
  // Correct outliers by confidence, never rescale the underlying image.
  const low = Math.floor(last / limit)
  const high = Math.max(low, Math.ceil(Math.min(last * limit, locked ? expected * 1.1 : Infinity)))
  const target = clamp(seen, low, high)
  if (seen !== target) {
    const indices = []
    for (let i = 0; i < L; i++) if (scores[i] > 12) indices.push(i)
    indices.sort((i, j) => scores[j] - scores[i])
    for (let j = 0; j < indices.length; j++) {
      const i = indices[j]
      result[i] = j < target ? Math.max(152, scores[i]) : Math.min(103, scores[i])
    }
  } else for (let i = 0; i < L; i++) result[i] = scores[i]
  // The downstream border uses 16 composited copies. Even weak pixels can
  // accumulate opaque white fringe there, so gate the probability before upscaling.
  for (let i = 0; i < L; i++) result[i] = clamp((result[i] - 128) * 3 + 127, 0, 255)
  return result
}
// A weak person mask can suddenly grow over a pet. Keep the confirmed person
// and remove only protrusions on pet pixels corroborated by both adjacent frames.
function personEdges(before, f, after) {
  if (
    !before?.rgb ||
    !after?.rgb ||
    !f.rgb ||
    f.shot !== before.shot ||
    f.shot !== after.shot ||
    f.t - before.t > 0.13 ||
    after.t - f.t > 0.13
  )
    return
  const sides = [before, after]
  for (const h of f.objects || []) {
    if (h.kind !== 0 || h.score <= 0.38 || h.score > 0.45 || !h.area) continue
    const people = sides.map((side) =>
      side.objects?.find((o) => {
        if (o.kind !== 0 || o.score < 0.25 || !o.area || o.area > 0.8 * h.area) return false
        let shared = 0
        for (let i = 0; i < L; i++) if (h.mask[i] > 127 && o.mask[i] > 127) shared++
        return shared > 0.75 * o.area && shared > 0.3 * h.area
      }),
    )
    if (!people.every(Boolean)) continue
    const safe = Uint8Array.from(h.mask)
    for (const d of f.selected) {
      if (!d.track || d.score < 0.45) continue
      const pets = sides.map((side) => side.selected.find((p) => p.track === d.track && p.score >= 0.4))
      if (!pets.every(Boolean)) continue
      for (let k = 0; k < L; k++) {
        if (!safe[k] || people.some((o) => o.mask[k] > 80) || pets.some((o) => o.mask[k] < 160))
          continue
        const j = k * 4
        const similar = (side) =>
          Math.abs(f.rgb[j] - side.rgb[j]) +
            Math.abs(f.rgb[j + 1] - side.rgb[j + 1]) +
            Math.abs(f.rgb[j + 2] - side.rgb[j + 2]) <
          95
        if (sides.every(similar)) safe[k] = 0
      }
    }
    f.personEdges ??= new Map()
    f.personEdges.set(h, safe)
  }
}
// Only selected pets share this visible silhouette. Per-ID masks still drive the picker,
// face anchors and tracking. Do not carry a mask through a cut or a true exit.
export function stabilize(frames) {
  const raw = frames.map(union)
  // Propagate a small partial occluder by one frame in either direction.
  // Only suppress pixels that still look like the occluder; never copy human RGB.
  for (const [i, f] of frames.entries()) {
    if (!f.rgb) continue
    for (const h of f.objects || []) {
      if (h.kind !== 0 || h.score < 0.38 || h.area > area(raw[i]) * 0.9 || competingMask(h, f.selected))
        continue
      for (const j of [i - 1, i + 1]) {
        const neighbor = frames[j]
        if (!neighbor?.rgb || f.shot !== neighbor.shot || Math.abs(f.t - neighbor.t) > 0.13) continue
        for (let k = 0; k < L; k++) {
          if (h.mask[k] < 150 || !raw[j][k]) continue
          const q = k * 4
          const error =
            Math.abs(f.rgb[q] - neighbor.rgb[q]) +
            Math.abs(f.rgb[q + 1] - neighbor.rgb[q + 1]) +
            Math.abs(f.rgb[q + 2] - neighbor.rgb[q + 2])
          if (error < 33) raw[j][k] = 0
        }
      }
    }
  }
  const sizes = raw.map(area)
  let prev,
    expected = 0,
    changes = 0,
    locked = false,
    lockedAt = 0
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i],
      prior = frames[i - 1],
      after = frames[i + 1]
    const dt = f.t - prior?.t
    const size = sizes[i]
    // A single, weaker partial person proposal between two duplicate pet/person
    // masks can erase half the animal. Require the very same track on both sides.
    f.stableMask = raw[i]
    f.duplicatePeople = new Set()
    f.personEdges = undefined
    personEdges(prior, f, after)
    if (
      prior &&
      after &&
      prior.shot === f.shot &&
      after.shot === f.shot &&
      dt <= 0.12 &&
      after.t - f.t <= 0.12
    ) {
      for (const d of f.selected) {
        const duplicate = (frame) =>
          frame.objects?.some((h) =>
            competingMask(
              h,
              frame.selected.filter((other) => other.track === d.track),
            ),
          )
        if (!duplicate(prior) || !duplicate(after)) continue
        for (const h of f.objects || []) {
          if (h.kind !== 0 || h.score > 0.5 || h.score > d.score - 0.1) continue
          let common = 0
          for (let k = 0; k < L; k++) if (h.mask[k] >= 142 && d.mask[k] >= 142) common++
          if (common > h.area * 0.65 && common > d.area * 0.4) f.duplicatePeople.add(h)
        }
      }
    }
    if (
      !size ||
      !prev ||
      prior.shot !== f.shot ||
      dt > 0.24 ||
      dt <= 0 ||
      !prior.selected.some((a) => f.selected.some((b) => b.track === a.track))
    ) {
      prev = size ? raw[i] : null
      expected = size
      locked = false
      continue
    }
    const last = area(prev)
    const radius = clamp(Math.ceil(dt * 30), 2, 5)
    const a = warp(prev, prior.rgb, f.rgb, radius)
    const b =
      after && sizes[i + 1] && after.shot === f.shot && after.t - f.t <= 0.24
        ? warp(raw[i + 1], after.rgb, f.rgb, radius)
        : null
    const predicted = area(a)
    // Reset on a genuinely new composition instead of leaving a ghost.
    let shared = 0
    for (let p = 0; p < L; p++) if (a[p] >= 128 && raw[i][p] >= 128) shared++
    if (shared < Math.min(size, predicted) * 0.24 || predicted < 6) {
      prev = raw[i]
      expected = size
      locked = false
      continue
    }
    if (!locked && size > expected * 1.65 && size > last * 1.45) {
      // Reject a step change, not a genuine sustained zoom.

      const merged = f.selected.some((d) =>
        prior.selected.some((old) => d.track === old.track && d.area > old.area * 2.25),
      )
      if (merged && i >= 2 && frames[i - 2].shot === f.shot) {
        locked = true
        lockedAt = f.t
      }
    }
    if (size < expected * 1.32 || f.t - lockedAt > 1.15) locked = false
    const limit = Math.exp(1.24 * dt)
    const result = step(raw[i], a, b, last, expected, limit, locked)
    if (Math.abs(size - area(result)) > size * 0.15) changes++
    f.stableMask = result
    prev = result
    expected = locked ? expected : clamp(size, expected / limit, expected * limit)
  }
  return changes
}

export function holdIndex(frames, peak) {
  if (!Number.isFinite(peak) || !frames.length) return -1
  return frames.reduce(
    (best, f, i) => (Math.abs(f.t - peak) < Math.abs(frames[best].t - peak) ? i : best),
    0,
  )
}
