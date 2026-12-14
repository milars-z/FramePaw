import { compare, distance, between } from './signals.js'
import { center, clips, overlap } from './tracks.js'
const limit = (x) => Math.min(1, Math.max(0, x))
const partNames = { eye: '眼周变化', ear: '耳部变化', mouth: '嘴部变化' }
export function refineMidframe(prev, next, rgb) {
  for (const d of next.objects) {
    if (!d.signal) continue
    const source = prev.objects
      .filter((a) => a.signal && overlap(a, d) > 0.38)
      .sort((a, b) => overlap(b, d) - overlap(a, d))[0]
    if (!source) continue
    d.mid = between(source.signal, d.signal, rgb)
    d.midIndex = prev.objects.indexOf(source)
  }
}
const point = (d) => {
  const [x, y] = center(d)
  return { x, y }
}
const scale = (a, b) => (Math.max(a.w, a.h) + Math.max(b.w, b.h)) / 2
function onEdge(p, d) {
  if (!p) return false
  const x = Math.floor(p.x / 8),
    y = Math.floor(p.y / 8)
  for (let j = Math.max(0, y - 1); j <= Math.min(63, y + 1); j++)
    for (let i = Math.max(0, x - 1); i <= Math.min(63, x + 1); i++)
      if (d.mask[64 * j + i] > 135) return true
  return false
}
function motion(d, old) {
  if (!old) return 0
  const dist = distance(point(d), point(old)) / Math.max(40, scale(d, old))
  let diff = 0
  for (let j = 0; j < 4096; j++) diff += Math.abs(d.mask[j] - old.mask[j]) / 255
  return limit(0.6 * dist + (0.52 * diff) / Math.max(6, d.area + old.area))
}
function pair(a, b, aa, bb) {
  const span = scale(a, b)
  if (span < 18 || overlap(a, b) > 0.74) return { value: 0 }
  const now = distance(point(a), point(b)) / span
  const before = distance(point(aa), point(bb)) / scale(aa, bb)
  const approach = limit((before - now) * 2.8)
  const near = limit((1.38 - now) * 1.3)
  const nose = !!(a.snout && b.snout && distance(a.snout, b.snout) < span * 0.4)
  const touch = (a.paws || []).some((p) => onEdge(p, b)) || (b.paws || []).some((p) => onEdge(p, a))
  const action = Math.min(1, motion(a, aa) + motion(b, bb))
  const value = limit(
    near * 0.3 + near * approach * 0.42 + (nose ? 0.29 : 0) + (touch ? 0.26 : 0) + near * action * 0.33,
  )
  return {
    value,
    label: nose ? '鼻尖靠近' : touch ? '爪部靠近' : approach > 0.22 ? '双宠靠近' : '同框动作',
  }
}
function measure(f, prev) {
  const stable = prev && prev.shot === f.shot && f.t - prev.t < 0.33
  const previous = (d) => (stable ? prev.pets.find((b) => b.track === d.track) : undefined)
  const parts = { eye: 0, ear: 0, mouth: 0 }
  let quality = 0,
    action = 0,
    duet = { value: 0 },
    midPeak = false,
    face = false
  for (const d of f.pets) {
    const old = previous(d)
    quality = Math.max(
      quality,
      0.52 * limit(d.score) + 0.25 * limit(d.sharp / 12) + 0.23 * limit(d.area / 320),
    )
    if (d.signal) face = true
    if (!old) continue
    action = Math.max(action, motion(d, old))
    const change = compare(d.signal, old.signal)
    if (change) {
      const mid = prev.objects?.[d.midIndex] === old ? d.mid : null
      for (const k of Object.keys(parts)) {
        if ((mid?.[k] || 0) > Math.max(0.25, change[k], ...Object.values(parts))) midPeak = true
        parts[k] = Math.max(parts[k], change[k], mid?.[k] || 0)
      }
    }
    for (const b of f.pets) {
      const bb = previous(b)
      if (!bb || b.track <= d.track) continue
      const interaction = pair(d, b, old, bb)
      if (interaction.value > duet.value) duet = interaction
    }
  }
  const key = Object.keys(parts).sort((a, b) => parts[b] - parts[a])[0]
  const detail = parts[key]
  const value =
    (0.24 * quality + 0.3 * action + 0.76 * detail + 0.71 * duet.value + (face ? 0.08 : 0)) *
    (stable ? 1 : 0.6)
  const label =
    duet.value > 0.38 && duet.value >= detail * 0.8
      ? duet.label
      : detail > 0.24
        ? partNames[key]
        : action > 0.22
          ? '动作变化'
          : f.pets.length > 1
            ? '同框'
            : face
              ? '面部清晰'
              : '完整动作'
  return {
    t: f.t,
    peak: midPeak ? f.t - 0.125 : f.t,
    value,
    detail,
    parts,
    duet: duet.value,
    action,
    label,
    ids: f.pets.map((d) => d.track),
  }
}
// Search short windows inside each continuous shot. Keep original long cuts selectable.
export function highlights(frames, duration) {
  const base = clips(frames, duration)
  const signals = frames.map((f, i) => measure(f, frames[i - 1]))
  const choices = []
  for (const c of base) {
    const segment = signals.filter((m) => m.t >= c.start && m.t < c.end)
    const len = c.end - c.start
    const ranked = []
    for (const m of segment) {
      if (!m.ids.length) continue
      const length = len <= 3.25 ? len : Math.min(len, m.duet > 0.38 ? 2.75 : 2.25)
      const start = Math.max(c.start, Math.min(c.end - length, m.peak - 0.44 * length))
      const end = start + length
      const inside = segment.filter((x) => x.t >= start && x.t < end)
      const near = inside.filter((x) => Math.abs(x.t - m.t) < 0.51)
      const present = inside.filter((x) => x.ids.length).length / inside.length
      const continuity =
        inside.filter((x) => x.ids.some((id) => m.ids.includes(id))).length / inside.length
      const best =
        (m.value + (0.28 * near.reduce((n, x) => n + x.value, 0)) / near.length) *
        present *
        (0.6 + 0.4 * continuity)
      ranked.push({
        ...c,
        start,
        end,
        peak: Math.max(start, m.peak),
        best,
        reason: m.label,
        parts: m.parts,
        pairScore: m.duet,
      })
    }
    for (const item of ranked.sort((a, b) => b.best - a.best)) {
      if (choices.some((w) => Math.min(w.end, item.end) - Math.max(w.start, item.start) > 0.28)) continue
      choices.push(item)
    }
  }
  const top = choices.sort((a, b) => b.best - a.best).slice(0, 3)
  const rest = base.filter(
    (c) => !top.some((t) => Math.abs(t.start - c.start) < 0.01 && Math.abs(t.end - c.end) < 0.01),
  )
  return { top, rest }
}
