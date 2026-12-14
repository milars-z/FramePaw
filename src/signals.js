// Appearance changes in eye-aligned coordinates, not semantic emotion predictions.
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const unit = (x) => Math.max(0, Math.min(1, x))
const average = (a) => (a.length ? a.reduce((n, v) => n + v, 0) / a.length : 0)

export function features(rgb, points) {
  const { l, r, mouth, ears } = points
  const dx = r.x - l.x,
    dy = r.y - l.y,
    s2 = dx * dx + dy * dy
  const local = (p) =>
    p && [((p.x - l.x) * dx + (p.y - l.y) * dy) / s2, ((p.y - l.y) * dx - (p.x - l.x) * dy) / s2]
  function patch(pt, w, h) {
    if (!pt) return null
    const samples = []
    let contrast = 0
    for (let j = -3; j <= 3; j++)
      for (let i = -4; i <= 4; i++) {
        const x = Math.round(pt.x + (dx * w * i) / 8 - (dy * h * j) / 6),
          y = Math.round(pt.y + (dy * w * i) / 8 + (dx * h * j) / 6)
        if (x < 0 || y < 0 || x >= 512 || y >= 512) return null
        const pos = 4 * (y * 512 + x)
        const v = (rgb[pos] + 2 * rgb[pos + 1] + rgb[pos + 2]) / 4
        if (j > -3) contrast += Math.abs(v - samples[samples.length - 9])
        samples.push(v)
      }
    const mean = average(samples)
    return {
      values: Int8Array.from(samples, (v) => Math.max(-125, Math.min(125, v - mean))),
      contrast: contrast / 54,
    }
  }
  return {
    points,
    span: Math.sqrt(s2),
    ears: ears.map(local),
    mouth: local(mouth),
    eyes: [patch(l, 0.55, 0.42), patch(r, 0.55, 0.42)],
    muzzle: patch(mouth, 0.91, 0.52),
    tips: ears.map((p) => patch(p, 0.57, 0.62)),
    bridge: patch({ x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 }, 0.32, 0.45),
  }
}
function change(a, b) {
  if (!a || !b) return 0
  // Allow a one-cell correction for small anchor jitter.
  let error = Infinity
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) {
      let total = 0
      for (let j = 1; j < 6; j++)
        for (let i = 1; i < 8; i++) {
          const p = j * 9 + i
          total += Math.abs(a.values[p] - b.values[p + dy * 9 + dx])
        }
      error = Math.min(error, total / 35)
    }
  return unit((error + Math.abs(a.contrast - b.contrast) * 0.6 - 3) / 31)
}
export function compare(a, b) {
  if (
    !a ||
    !b ||
    a.points.source !== b.points.source ||
    Math.min(a.span, b.span) / Math.max(a.span, b.span) < 0.63
  )
    return null
  const shift = (p, q) => (p && q ? unit((Math.hypot(p[0] - q[0], p[1] - q[1]) - 0.045) / 0.28) : 0)
  const common = change(a.bridge, b.bridge)
  const eyes = average(a.eyes.map((v, i) => change(v, b.eyes[i])))
  const mouth = change(a.muzzle, b.muzzle)
  const ear = Math.max(
    ...a.tips.map((v, i) => 0.56 * change(v, b.tips[i]) + 0.44 * shift(a.ears[i], b.ears[i])),
  )
  const quality = unit(Math.min(a.span, b.span) / 24)
  const baseline = 0.48 * common + 0.22 * Math.min(eyes, mouth, ear)
  return {
    eye: unit(eyes - baseline) * quality,
    ear: unit(ear - baseline) * quality,
    mouth: unit(mouth + 0.16 * shift(a.mouth, b.mouth) - baseline) * quality,
  }
}
export function between(a, b, rgb) {
  if (
    !a ||
    !b ||
    a.points.source !== b.points.source ||
    distance(a.points.l, b.points.l) > a.span * 0.52
  )
    return null
  const mix = (u, v) => (u && v ? { x: (u.x + v.x) / 2, y: (u.y + v.y) / 2 } : null)
  const mid = features(rgb, {
    source: a.points.source,
    l: mix(a.points.l, b.points.l),
    r: mix(a.points.r, b.points.r),
    mouth: mix(a.points.mouth, b.points.mouth),
    ears: a.points.ears.map((p, i) => mix(p, b.points.ears[i])),
  })
  const l = compare(a, mid),
    r = compare(mid, b),
    base = compare(a, b)
  if (!l || !r || !base) return null
  const result = {}
  for (const key of ['eye', 'mouth', 'ear'])
    result[key] = Math.max(0, Math.min(l[key], r[key]) - 0.68 * base[key])
  return result
}
