export function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
    h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  const s = Math.max(0, w) * Math.max(0, h)
  return s / (a.w * a.h + b.w * b.h - s)
}
export const center = (a) => [a.x + a.w * 0.5, a.y + a.h * 0.5]
export const color = (id) =>
  ['#00debf', '#ff9051', '#9780ff', '#ff659b', '#ffe430', '#4dc3ff'][id - 1] ||
  'hsl(' + id * 137.508 + ' 80% 56%)'
export function describe(d, mask, rgb) {
  // Masked spatial colour histograms. Do not sample the surrounding room.
  const hist = Array(48).fill(0),
    sums = Array.from({ length: 12 }, () => [0, 0, 0, 0])
  let n = 0,
    edge = 0
  for (let i = 0; i < 4096; i++) {
    if (mask[i] < 142) continue
    const x = (i % 64) * 8 + 4,
      y = (i >> 6) * 8 + 4
    if (x < d.x || y < d.y || x > d.x + d.w || y > d.y + d.h) continue
    const p = (y * 512 + x) * 4,
      r = rgb[p],
      g = rgb[p + 1],
      b = rgb[p + 2],
      light = (r + g + b) / 3
    const k = Math.min(3, Math.floor(light / 64)) * 3 + (r - b > 25 ? 1 : b - r > 13 ? 2 : 0)
    const q = (x > d.x + d.w * 0.5 ? 1 : 0) + (y > d.y + d.h * 0.5 ? 2 : 0)
    hist[q * 12 + k]++
    const s = sums[k]
    s[0] += r
    s[1] += g
    s[2] += b
    s[3]++
    edge += Math.abs(g - rgb[p + 5])
    n++
  }
  if (n < 3) return null
  return {
    hist: hist.map((v) => v / n),
    sharp: edge / n,
    area: n,
    palette: sums
      .sort((a, b) => b[3] - a[3])
      .filter((s) => s[3])
      .slice(0, 4)
      .map((s) => s.slice(0, 3).map((c) => Math.round(c / s[3]))),
  }
}
export const affinity = (a, b) => a.hist.reduce((n, v, i) => n + Math.min(v, b.hist[i]), 0)
export function score(a, b, dt = 0) {
  // Animal class labels can flicker under blur. Require continuity for a class change.
  if (!a.kind || !b.kind) return -1
  if (
    a.kind !== b.kind &&
    overlap(a, b) < 0.13 &&
    (!([15, 16].includes(a.kind) && [15, 16].includes(b.kind)) || affinity(a, b) < 0.15)
  )
    return -1
  const [x, y] = center(a),
    [u, v] = center(b),
    size = Math.max(38, Math.hypot(a.w, a.h))
  const dr =
    Math.min(Math.hypot(x - u, y - v), Math.hypot(x + (a.vx || 0) * dt - u, y + (a.vy || 0) * dt - v)) /
    size
  if (dr > 1.35) return -1
  return (
    0.27 * overlap(a, b) +
    0.33 * Math.max(0, 1 - dr) +
    0.3 * affinity(a, b) +
    0.1 * Math.max(0, 1 - Math.abs(x - u) / Math.max(a.w, b.w))
  )
}
export function match(refs, objs, t, min = 0.33) {
  const pairs = []
  for (const a of refs)
    for (const b of objs) {
      const s = score(a, b, t - a.t)
      if (s > min) pairs.push({ a, b, s })
    }
  const used = new Set()
  for (const { a, b } of pairs.sort((x, y) => y.s - x.s)) {
    if (used.has(a.track) || b.track) continue
    b.track = a.track
    used.add(a.track)
    const dt = Math.max(0.05, t - a.t)
    b.vx = 0.55 * (a.vx || 0) + (0.45 * (center(b)[0] - center(a)[0])) / dt
    b.vy = 0.55 * (a.vy || 0) + (0.45 * (center(b)[1] - center(a)[1])) / dt
  }
}
export function track(frames, threshold) {
  const active = new Map()
  let uid = 0,
    last,
    shot = 0
  for (const f of frames) {
    if (last && f.thumb.reduce((s, v, i) => s + Math.abs(v - last.thumb[i]), 0) / 64 > 52) {
      active.clear()
      shot++
    }
    last = f
    f.shot = shot
    const refs = [...active.values()].filter((d) => f.t - d.t <= 0.82)
    const animals = f.objects.filter((d) => d.kind)
    const fresh = animals.filter((d) => d.score >= threshold)
    match(refs, fresh, f.t, 0.29)
    const weak = f.objects.filter((d) => d.kind && d.score < threshold)
    match(
      refs.filter((d) => !fresh.some((x) => x.track === d.track)),
      weak,
      f.t,
      0.43,
    )
    f.pets = []
    for (const d of [...fresh, ...weak]) {
      if (!d.track && d.score < threshold) continue
      // A small low-confidence region adjoining a large pet is often its tail.
      // Existing tracks survive, as do small animals in sensitive mode.
      if (
        !d.track &&
        threshold > 0.2 &&
        d.score < 0.46 &&
        animals.some((a) => a.score > d.score && a.area > 4 * d.area)
      )
        continue
      d.track ||= ++uid
      d.t = f.t
      const prev = active.get(d.track)
      if (!prev || d.area >= prev.area * 0.32 || f.t - prev.t > 0.45) active.set(d.track, d)
      f.pets.push(d)
    }
    f.pets.sort((a, b) => a.track - b.track)
  }
  const votes = new Map()
  for (const f of frames)
    for (const d of f.pets) {
      if (!votes.has(d.track)) votes.set(d.track, {})
      const v = votes.get(d.track)
      v[d.label] = (v[d.label] || 0) + d.score
    }
  for (const f of frames)
    for (const d of f.pets) {
      d.label = Object.entries(votes.get(d.track)).sort((a, b) => b[1] - a[1])[0][0]
    }
  return uid
}
export function nearest(frames, t) {
  return frames.reduce((a, b) => (Math.abs(t - a.t) <= Math.abs(t - b.t) ? a : b))
}
// Preview at the analysis cadence. Only reject a transient expansion when the
// same pet has a consistent footprint before and after it. Keep detector data intact.
function previewPets(frames,index){
  const base=frames[index]
  const ref=(d,step)=>{
    for(let j=1;j<=2;j++){
      const f=frames[index+step*j]
      if(!f||f.shot!==base.shot||Math.abs(f.t-base.t)>.51)return
      const v=f.pets.find(a=>a.track===d.track)
      if(v && v.area<d.area*.62) return v
    }
  }
  return base.pets.map(d=>{
    const a=ref(d,-1),b=ref(d,1)
    if(!a||!b||overlap(a,b)<.52||Math.min(a.area,b.area)<.73*Math.max(a.area,b.area))return d
    const kept=Uint8Array.from(d.mask,(v,k)=>Math.min(v,Math.max(a.mask[k],b.mask[k])))
    if(kept.reduce((n,v)=>n+Number(v>=128),0)<a.area*.7)return d
    return {...d,mask:kept,x:(a.x+b.x)/2,y:(a.y+b.y)/2,w:(a.w+b.w)/2,h:(a.h+b.h)/2}
  })
}
export function preview(frames,t){
  const base=nearest(frames,t), i=frames.indexOf(base)
  const pets=previewPets(frames,i)
  const j=i+(base.t<t?1:-1), next=frames[j]
  if(!next||next.shot!==base.shot)return {...base,pets}
  const fraction=(t-base.t)/(next.t-base.t)
  const others=previewPets(frames,j)
  return {...base,pets:pets.map(d=>{
    const pair=others.find(a=>a.track===d.track)
    if(!pair||Math.min(pair.area,d.area)<.48*Math.max(pair.area,d.area))return d
    const [x,y]=center(d), [u,v]=center(pair)
    return {...d,dx:(u-x)*fraction,dy:(v-y)*fraction}
  })}
}
export function interaction(f, prev) {
  let best = 0
  function gap(a, b) {
    const [x, y] = center(a),
      [u, v] = center(b)
    return Math.hypot((x - u) / ((a.w + b.w) / 2), (y - v) / ((a.h + b.h) / 2))
  }
  for (const a of f.pets)
    for (const b of f.pets)
      if (a.track < b.track) {
        const before = prev?.pets.find((d) => d.track === a.track),
          other = prev?.pets.find((d) => d.track === b.track)
        const distance = gap(a, b),
          approach = before && other ? Math.max(0, gap(before, other) - distance) : 0
        if (distance < 1.55) best = Math.max(best, Math.min(1, 1.55 - distance + 0.55 * approach))
      }
  return best
}
export function moment(f, prev) {
  let m = 0
  for (const a of f.pets) {
    const b = prev?.pets.find((b) => a.track === b.track)
    let delta = 0
    if (b) {
      let diff = 0
      for (let i = 0; i < a.mask.length; i++) diff += Math.abs(a.mask[i] - b.mask[i]) / 255
      delta = Math.min(0.55, diff / Math.max(4, a.area))
    }
    m += a.score * 0.48 + Math.min(0.28, a.sharp * 0.018) + delta * 0.9 + (a.face?.votes ? 0.68 : 0)
  }
  return m + Number(f.pets.length >= 2) * 0.28 + 0.62 * interaction(f, prev)
}
// Choose an action window, not a fixed-length slice from the first detection.
export function clips(frames, duration) {
  const list = []
  let shotStart = 0
  for (let i = 1; i <= frames.length; i++) {
    if (i < frames.length && frames[i].shot === frames[shotStart].shot) continue
    const shot = frames.slice(shotStart, i)
    const lo = shot[0].t, hi = frames[i]?.t ?? duration
    const visible = shot.filter((f) => f.pets.length)
    let start = 0
    for (let j = 1; j <= visible.length; j++) {
      const a = visible[j - 1], b = visible[j]
      if (b && b.t - a.t <= 0.8 &&
          (b.t - a.t <= 0.26 || a.pets.some((p) => b.pets.some((q) => q.track === p.track)))) continue
      if (a) {
        let low = Math.max(lo, visible[start].t - 0.25)
        const high = Math.min(hi, a.t + 0.35)
        const run = visible.slice(start, j)
        while (high - low > 8) {
          // Longer continuous takes still need a cut; prefer a quiet transition, leaving room for the next clip.
          const candidates = run.filter((f) => f.t >= low + 4.5 && f.t <= Math.min(low + 7.5, high - 1))
          const cost = (f) => {
            const index = run.indexOf(f)
            const activity = motion(f, run[index - 1]) + motion(run[index + 1], f)
            return activity + 0.08 * Math.abs(f.t - low - 6)
          }
          const cut = candidates.sort((a, b) => cost(a) - cost(b))[0]?.t ?? low + 6
          addWindow(run, low, cut)
          low = cut
        }
        addWindow(run, low, high)
      }
      start = j
    }
    shotStart = i
  }
  function addWindow(run, start, end) {
    // Do not pad a short shot across an actual shot boundary in order to reach the UI minimum.
    if (end - start < 0.3999) return
    const picked = run.filter((f) => f.t >= start && f.t < end)
    if (!picked.length) return
    let peak = picked[0].t, best = -1, close = false, multi = false, faces = false
    for (let k = 0; k < picked.length; k++) {
      const f = picked[k], before = picked[k - 1]
      const rank = moment(f, before)
      if (rank > best) { best = rank; peak = f.t }
      close ||= interaction(f, before) > 0.48
      multi ||= f.pets.length > 1
      faces ||= f.pets.some((p) => p.face)
    }
    list.push({ start, end, peak, best, close, multi, faces })
  }
  return list.sort((a, b) => b.best - a.best)
}
function motion(f, prev) {
  if (!f || !prev) return 1
  const distances = f.pets.map((a) => {
    const b = prev.pets.find((p) => p.track === a.track)
    if (!b) return 1
    const [x, y] = center(a), [u, v] = center(b)
    const delta = Math.hypot(x - u, y - v) / Math.max(18, a.w, a.h)
    let mask = 0
    for (let k = 0; k < a.mask.length; k++) mask += Math.abs(a.mask[k] - b.mask[k]) / 255
    return Math.min(1, delta + mask / Math.max(4, a.area, b.area))
  })
  return Math.max(0, ...distances)
}
