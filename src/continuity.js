import { affinity, center, overlap } from './tracks.js'

const mix = (a, b, t) => a + (b - a) * t

function projected(a, b, t) {
  const source = t < 0.5 ? a : b
  const p = {
    ...source, x: mix(a.x, b.x, t), y: mix(a.y, b.y, t),
    w: mix(a.w, b.w, t), h: mix(a.h, b.h, t), recovered: true,
  }
  const mask = new Uint8Array(4096)
  // Warp the nearer observed shape into the interpolated box. Use current video pixels, not an old image.
  for (let y = 0; y < 64; y++) {
    const srcY = Math.floor((source.y + ((y * 8 + 4 - p.y) / p.h) * source.h) / 8)
    if (srcY < 0 || srcY >= 64) continue
    for (let x = 0; x < 64; x++) {
      const srcX = Math.floor((source.x + ((x * 8 + 4 - p.x) / p.w) * source.w) / 8)
      if (srcX >= 0 && srcX < 64) mask[y * 64 + x] = source.mask[srcY * 64 + srcX]
    }
  }
  p.mask = mask
  if (source.face) {
    p.face = {
      x: p.x + (source.face.x - source.x) * p.w / source.w,
      y: p.y + (source.face.y - source.y) * p.h / source.h,
      w: source.face.w * p.w / source.w,
    }
  }
  return p
}

export function recoverShortGaps(frames) {
  const tracks = new Map()
  let recovered = 0
  for (let i = 0; i < frames.length; i++) {
    const next = frames[i]
    for (const b of next.selected) {
      const old = tracks.get(b.track)
      tracks.set(b.track, { i, b })
      if (!old || i - old.i <= 1 || i - old.i > 3) continue
      const prev = frames[old.i], a = old.b
      // Extrapolation, genuine exits, shot changes, and ambiguous overlap remain untouched.
      if (prev.shot !== next.shot || next.t - prev.t > 0.26 ||
          a.kind !== b.kind || a.score < 0.3 || b.score < 0.3 || affinity(a, b) < 0.36 ||
          Math.min(a.w / b.w, b.w / a.w, a.h / b.h, b.h / a.h) < 0.72) continue
      const [x, y] = center(a), [u, v] = center(b)
      if (Math.hypot(x - u, y - v) > 0.4 * Math.max(a.w, a.h)) continue
      const gap = frames.slice(old.i + 1, i)
      const proposals = gap.map((f) => projected(a, b, (f.t - prev.t) / (next.t - prev.t)))
      if (gap.some((f, j) => f.shot !== next.shot ||
          [...(f.detected ?? []), ...f.selected].some((p) => p.track !== b.track && overlap(p, proposals[j]) > 0.18))) continue
      for (let j = 0; j < gap.length; j++) {
        proposals[j].t = gap[j].t
        gap[j].selected.push(proposals[j])
        gap[j].selected.sort((a, b) => a.track - b.track)
        recovered++
      }
    }
  }
  return recovered
}
