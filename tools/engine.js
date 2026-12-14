// Only supplied by tools/hq.mjs in its offline Chromium context.
export async function trackLocal(work) {
  const first = work[0]
  const seed = first.selected.map(({ x, y, w, h, mask }) => ({ x, y, w, h, mask: Array.from(mask) }))
  if (!seed.length || work.some((f) => f.shot !== first.shot))
    throw Error('本地精细模式需要首帧有宠物且选段内没有切镜头。')
  const output = await window.propagate({ frame: first.frame, seed, images: work.map((f) => f.still) })
  if (output.length !== work.length) throw Error('模型返回的帧数不匹配。')
  for (const [i, png] of output.entries()) {
    if (!png) continue
    const img = new Image()
    img.src = 'data:image/png;base64,' + png
    await img.decode()
    const c = document.createElement('canvas')
    c.width = c.height = 512
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const alpha = ctx.getImageData(0, 0, 512, 512)
    for (let k = 0; k < alpha.data.length; k += 4) alpha.data[k + 3] = alpha.data[k]
    ctx.putImageData(alpha, 0, 0)
    work[i].externalMatte = c
  }
}
