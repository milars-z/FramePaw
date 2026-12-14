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
// Track evidence across ±0.5 s. Use one shared scale so a changing box alone
// cannot make two animals look as if they moved together.
function pair(a, b, aa, bb, context) {
  const span = scale(a, b)
  if (span < 18 || overlap(a, b) > 0.74) return null
  const samples = context.map((f) => {
    if (!f) return null
    const x = f.pets.find((d) => d.track === a.track)
    const y = f.pets.find((d) => d.track === b.track)
    if (!x || !y || overlap(x, y) > 0.74) return null
    return { gap: distance(point(x), point(y)) / span, confidence: Math.min(x.score, y.score) }
  })
  const good = samples.filter(Boolean)
  if (good.length < 3) return null
  const now = distance(point(a), point(b)) / span
  const before = samples[0]?.gap ?? samples[1]?.gap ?? now
  const after = samples[4]?.gap ?? samples[3]?.gap ?? now
  const approach = limit((before - now - 0.055) * 3)
  const rebound = approach > 0.33 && after - now > 0.16 && now < 1.08
  const near = limit((1.48 - now) * 1.45)
  const nose = !!(a.snout && b.snout && distance(a.snout, b.snout) < span * 0.4)
  const touch = (a.paws || []).some((p) => onEdge(p, b)) || (b.paws || []).some((p) => onEdge(p, a))
  const relative =
    Math.hypot(
      point(a).x - point(aa).x - point(b).x + point(bb).x,
      point(a).y - point(aa).y - point(b).y + point(bb).y,
    ) / span
  const action = limit(relative * 3 + 0.35 * Math.min(motion(a, aa), motion(b, bb)))
  const confidence = limit(good.reduce((n, v) => n + v.confidence, 0) / good.length / 0.43)
  const support = (0.4 + (0.6 * good.length) / context.length) * (0.35 + 0.65 * confidence)
  const value =
    support *
    limit(
      near * (0.16 + 0.38 * approach + 0.34 * action) +
        (nose ? 0.31 : 0) +
        (touch ? 0.24 : 0) +
        (rebound ? 0.16 : 0),
    )
  return {
    value,
    ids: [a.track, b.track],
    label: nose
      ? '鼻尖靠近'
      : touch
        ? '爪部靠近'
        : rebound
          ? '靠近又分开'
          : approach > 0.26
            ? '双宠靠近'
            : '同框动作',
  }
}

function tilt(a, b, c) {
  if (
    !a ||
    !b ||
    !c ||
    [a, c].some(
      (s) =>
        s.points.source !== b.points.source ||
        Math.min(s.span, b.span) < 18 ||
        Math.abs(s.span / b.span - 1) > 0.24,
    )
  )
    return 0
  const angle = ({ points: { l, r } }) => Math.atan2(r.y - l.y, r.x - l.x)
  const delta = angle(b) - angle(a)
  // A single outlier returning immediately to baseline is often an unstable eye.
  if (Math.abs(angle(c) - angle(b)) > Math.abs(delta) * 0.65) return 0
  return limit((Math.abs(delta) - 0.15) / 0.36)
}

function measure(f, i, frames) {
  const context = frames
    .slice(Math.max(0, i - 2), i + 3)
    .filter((x) => x.shot === f.shot && Math.abs(x.t - f.t) <= 0.51)
  const at = (offset) => context.find((x) => Math.abs(x.t - f.t - offset) < 0.01)
  const prev = at(-0.25)
  const nearby = [-0.5, -0.25, 0, 0.25, 0.5].map(at)
  const previous = (d) => prev?.pets.find((b) => b.track === d.track)
  let quality = 0,
    action = 0,
    duet = { value: 0 },
    face = false
  let expression = { strength: 0, peak: f.t, parts: { eye: 0, ear: 0, mouth: 0 } }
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
      const find = (frame) => frame?.pets.find((x) => x.track === d.track)?.signal
      const next = find(nearby[3])
      const outgoing = compare(d.signal, next),
        baseline = compare(old.signal, next)
      const parts = {},
        midWins = {}
      for (const key of Object.keys(change)) {
        // Brief, localized excursion with a return to the original appearance.
        const pulse =
          baseline && outgoing ? Math.max(0, Math.min(change[key], outgoing[key]) - baseline[key]) : 0
        const direct = change[key] + 0.32 * pulse,
          middle = 1.18 * (mid?.[key] || 0)
        parts[key] = Math.max(direct, middle)
        midWins[key] = middle > direct
      }
      const key = Object.keys(parts).sort((a, b) => parts[b] - parts[a])[0]
      const turn = Math.min(tilt(find(nearby[0]), d.signal, next), tilt(old.signal, d.signal, next))
      const strength = Math.max(turn * 0.72, parts[key])
      if (strength > expression.strength) {
        const rotated = turn * 0.72 > parts[key]
        expression = {
          strength,
          parts,
          track: d.track,
          label: rotated ? '歪头动作' : partNames[key],
          peak: !rotated && midWins[key] ? f.t - 0.125 : f.t,
        }
      }
    }
    for (const b of f.pets) {
      const bb = previous(b)
      if (!bb || b.track <= d.track) continue
      const interaction = pair(d, b, old, bb, nearby)
      if (interaction && interaction.value > duet.value) duet = interaction
    }
  }
  const detail = expression.strength
  const value =
    (0.24 * quality + 0.3 * action + 0.76 * detail + 0.92 * duet.value + (face ? 0.08 : 0)) *
    (prev ? 1 : 0.6)
  const kind =
    duet.value > 0.38 && duet.value >= detail * 0.8 ? 'pair' : detail > 0.24 ? 'face' : 'motion'
  const label =
    kind === 'pair'
      ? duet.label
      : kind === 'face'
        ? expression.label
        : action > 0.22
          ? '动作变化'
          : f.pets.length > 1
            ? '同框'
            : face
              ? '面部清晰'
              : '完整动作'
  return {
    t: f.t,
    peak: kind === 'face' ? expression.peak : f.t,
    kind,
    value,
    detail,
    parts: expression.parts,
    duet: duet.value,
    action,
    label,
    ids: f.pets.map((d) => d.track),
    focus: kind === 'pair' ? duet.ids : kind === 'face' ? [expression.track] : [],
  }
}

// Keep the best overall moment, then prefer comparably strong, different reactions.
export function rankCuts(candidates, preference = 'auto') {
  const top = []
  const score = (c) =>
    c.best *
    (c.kind === preference ? 1.55 : 1) *
    (top.some((t) => t.reason === c.reason) ? 0.68 : top.some((t) => t.kind === c.kind) ? 0.86 : 1)
  while (top.length < 3) {
    const next = candidates
      .filter((c) => !top.some((t) => Math.min(t.end, c.end) - Math.max(t.start, c.start) > 0.28))
      .sort((a, b) => score(b) - score(a))[0]
    if (!next) break
    top.push(next)
  }
  return top
}

// Replace only the closest sample; retain the requested number of frames and playback cadence.
export function sampleTimes(start, end, count, peak) {
  const step = (end - start) / count
  const times = Array.from({ length: count }, (_, i) => start + step * i)
  if (Number.isFinite(peak) && peak >= start && peak < end)
    times[Math.min(count - 1, Math.round((peak - start) / step))] = peak
  return times
}
// Search short windows inside each continuous shot. Keep original long cuts selectable.
export function highlights(frames, duration, preference = 'auto') {
  const base = clips(frames, duration)
  const signals = frames.map(measure)
  const choices = []
  for (const c of base) {
    const segment = signals.filter((m) => m.t >= c.start && m.t < c.end)
    const len = c.end - c.start

    for (const m of segment) {
      if (!m.ids.length) continue
      const length = len <= 3.25 ? len : Math.min(len, m.kind === 'pair' ? 2.75 : 2.25)
      const start = Math.max(c.start, Math.min(c.end - length, m.peak - 0.44 * length))
      const end = start + length
      const inside = segment.filter((x) => x.t >= start && x.t < end)
      const near = inside.filter((x) => Math.abs(x.t - m.t) < 0.51)
      const present = inside.filter((x) => x.ids.length).length / inside.length
      const continuity =
        inside.filter((x) => x.ids.some((id) => m.ids.includes(id))).length / inside.length
      // Require both actors over the full window for a pair recommendation.
      const coverage = m.focus.length
        ? inside.filter((x) => m.focus.every((id) => x.ids.includes(id))).length / inside.length
        : continuity
      if (m.kind === 'pair' && coverage < 0.43) continue
      const best =
        (m.value + (0.28 * near.reduce((n, x) => n + x.value, 0)) / near.length) *
        present *
        (0.5 + 0.5 * coverage)
      choices.push({
        kind: m.kind,
        coverage,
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
  }
  const top = rankCuts(choices, preference)
  const rest = base.filter(
    (c) => !top.some((t) => Math.abs(t.start - c.start) < 0.01 && Math.abs(t.end - c.end) < 0.01),
  )
  const high = Math.max(0, ...choices.map((c) => c.best))
  const options = [...new Set(choices.filter((c) => c.best >= 0.65 * high).map((c) => c.kind))]
  return choices.length ? { top, rest, options } : { top, rest }
}
