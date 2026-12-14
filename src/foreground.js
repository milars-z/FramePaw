// Competing person and pet logits sometimes describe exactly the same pixels.
// Never add person pixels. Only veto subtraction for a near-duplicate of a tracked pet.
export function competingMask(person, pets) {
  if (person.kind !== 0 || person.score > 0.72) return false
  return pets.some((p) => {
    if (!p.track || p.recovered || p.score < 0.38 || person.score > p.score + 0.15) return false
    let n = 0,
      m = 0,
      both = 0
    for (let i = 0; i < p.mask.length; i++) {
      const a = person.mask[i] > 142,
        b = p.mask[i] > 142
      if (a) n++
      if (b) m++
      if (a && b) both++
    }
    return both > 25 && both > 0.72 * m && both > 0.65 * n
  })
}

// Advise only. Never change privacy-sensitive scene settings automatically.
export function maskRisk(frames, ids) {
  if (!ids.size) return ''
  let lost = false,
    jump = false,
    person = false,
    apart = false
  let previous = new Map()
  for (const f of frames) {
    const current = new Map(f.pets.filter((d) => ids.has(d.track)).map((d) => [d.track, d]))
    if (current.size < ids.size) lost = true
    if (current.size > 1) {
      const list = [...current.values()]
      for (const a of list)
        for (const b of list) {
          if (a.track >= b.track) continue
          const x = Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w)
          const y = Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h)
          if (Math.hypot(x, y) > 0.35 * Math.max(a.w, a.h, b.w, b.h)) apart = true
        }
    }
    for (const [id, d] of current) {
      const last = previous.get(id)
      if (last && Math.max(last.area, d.area) > 1.7 * Math.min(last.area, d.area)) jump = true
      for (const human of f.objects || []) {
        if (human.kind !== 0 || human.score < 0.38) continue
        if (
          d.x < human.x + human.w &&
          human.x < d.x + d.w &&
          d.y < human.y + human.h &&
          human.y < d.y + d.h
        )
          person = true
      }
    }
    previous = current
  }
  return person ? 'person' : lost ? 'gap' : jump ? 'edge' : apart ? 'space' : ''
}
