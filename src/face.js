// Frontal cat detector. Evaluate the 24x24 Haar stumps on a luminance pyramid.
export function catFace(gray, side, box, stages) {
  const { x, y, w, h } = box,
    hits = []
  for (let width = Math.min(w, h) * 0.99; width >= Math.max(40, Math.min(w, h) * 0.28); width /= 1.16) {
    const step = width / 24,
      W = Math.min(150, Math.floor(w / step) + 1),
      H = Math.min(150, Math.floor(h / step) + 1)
    const pitch = W + 1,
      ii = new Float64Array(pitch * (H + 1)),
      sq = new Float64Array(ii.length)
    for (let j = 0; j < H; j++) {
      let sum = 0,
        s = 0
      for (let i = 0; i < W; i++) {
        const g =
          gray[
            Math.min(side - 1, Math.round(y + j * step)) * side +
              Math.min(side - 1, Math.round(x + i * step))
          ]
        const k = (j + 1) * pitch + i + 1
        ii[k] = ii[k - pitch] + (sum += g)
        sq[k] = sq[k - pitch] + (s += g * g)
      }
    }
    function rect(a, b, u, v, r, t) {
      const i = b + u + pitch * v,
        j = i + pitch * t
      return a[i] - a[i + r] - a[j] + a[j + r]
    }
    for (let j = 0; j <= H - 24; j++)
      scan: for (let i = 0; i <= W - 24; i++) {
        const base = j * pitch + i,
          mean = rect(ii, base, 1, 1, 22, 22)
        const norm = Math.sqrt(Math.max(0, 484 * rect(sq, base, 1, 1, 22, 22) - mean * mean))
        if (norm < 4400) continue
        for (const [threshold, trees] of stages) {
          let total = 0
          for (const [limit, left, right, parts] of trees) {
            let v = 0
            for (const [u, y0, r, t, m] of parts) v += m * rect(ii, base, u, y0, r, t)
            total += v < limit * norm ? left : right
          }
          if (total < threshold) continue scan
        }
        hits.push({ x: x + (i + 12) * step, y: y + (j + 12) * step, w: width })
      }
  }
  let best = null
  for (const a of hits) {
    const close = hits.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.w * 0.23)
    if (close.length >= 2 && (!best || close.length > best.votes)) {
      const avg = (k) => close.reduce((n, d) => n + d[k], 0) / close.length
      best = { x: avg('x'), y: avg('y'), w: avg('w'), votes: close.length }
    }
  }
  return best
}
