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
