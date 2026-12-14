// RTMDet emits 64 x 64 mask probabilities in the same 512 x 512 coordinates as its box.
// Never invent RGB. Recover only nearby connected detector evidence or a tiny enclosed alpha hole.
const N = 64
const id = (x, y) => y * N + x
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export function petMatte(d) {
  const original = d.mask, alpha = new Uint8Array(N * N)
  const x0 = clamp(Math.ceil((d.x - 4) / 8 - 0.5), 0, N - 1)
  const y0 = clamp(Math.ceil((d.y - 4) / 8 - 0.5), 0, N - 1)
  const x1 = clamp(Math.floor((d.x + d.w + 4) / 8 - 0.5), x0, N - 1)
  const y1 = clamp(Math.floor((d.y + d.h + 4) / 8 - 0.5), y0, N - 1)
  const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1
  const neighbors = (x, y) => [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]
  const supports = (x, y) => x >= 0 && y >= 0 && x < N && y < N
  const keepOutside = []
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const k = id(x,y)
      alpha[k] = original[k]
      if ((x === x0 || x === x1 || y === y0 || y === y1) && alpha[k] >= 166)
        keepOutside.push([x,y,0])
    }
  }
  for (let i = 0; i < keepOutside.length; i++) {
    const [x,y,step] = keepOutside[i]
    if (step >= 2) continue
    for (const [u,v] of neighbors(x,y)) {
      if (!supports(u,v) || inside(u,v)) continue
      const k = id(u,v)
      if (!alpha[k] && original[k] >= 166) {
        alpha[k] = original[k]
        keepOutside.push([u,v,step+1])
      }
    }
  }
  // Only a one-cell pinhole enclosed on all eight sides. Do not close open gaps between legs.
  for (let y = y0+1; y < y1; y++) {
    for (let x = x0+1; x < x1; x++) {
      const k = id(x,y)
      if (original[k] >= 135) continue
      let enclosed = true
      let softest = 255
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (!j && !i) continue
        const v = original[id(x+i,y+j)]
        if (v < 190) enclosed = false
        softest = Math.min(softest,v)
      }
      if (enclosed) alpha[k] = softest
    }
  }
  // An expanded render frame, not a replacement detector box for matching.
  let left = d.x, right = d.x + d.w, top = d.y, bottom = d.y + d.h
  for (const [x,y,step] of keepOutside) {
    if (!step) continue
    left = Math.min(left, x * 8)
    right = Math.max(right, (x+1) * 8)
    top = Math.min(top, y * 8)
    bottom = Math.max(bottom, (y+1) * 8)
  }
  return { alpha, left, right, top, bottom }
}
