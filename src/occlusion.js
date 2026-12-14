const N = 64, count = N * N
const at = (x,y) => y*N+x
const valid = (x,y) => x>=0 && x<N && y>=0 && y<N
const colorError = (a, p, b, q) => (
  Math.abs(a[4*p]-b[4*q])+Math.abs(a[4*p+1]-b[4*q+1])+Math.abs(a[4*p+2]-b[4*q+2])
)/3
function sole(f) {
  return f?.selected.length === 1 && !f.selected[0].recovered ? f.selected[0] : null
}
function reference(cur, d, f, sign) {
  const a = sole(f)
  if (!a || a.track !== d.track || f.shot !== cur.shot || !f.rgb || a.score < .30 ||
      Math.abs(f.t-cur.t) > .29 || (f.t-cur.t)*sign <= 0) return
  const dx0 = Math.round((d.x+d.w/2-a.x-a.w/2)/8)
  const dy0 = Math.round((d.y+d.h-a.y-a.h)/8)
  if (Math.abs(dx0)>3 || Math.abs(dy0)>3) return
  let best
  const cut = Math.floor(Math.max(d.y+d.h*.47,a.y+a.h*.47)/8)
  for(let dy=dy0-1;dy<=dy0+1;dy++) for(let dx=dx0-1;dx<=dx0+1;dx++){
    if (Math.abs(dx)>3 || Math.abs(dy)>3) continue
    let fit=0, seen=0, error=0
    for(let y=cut;y<N;y++) for(let x=0;x<N;x++){
      const p=at(x,y),u=x-dx,v=y-dy
      if(d.mask[p]<165)continue
      seen++
      if(!valid(u,v)||a.mask[at(u,v)]<165)continue
      fit++
      error+=colorError(cur.rgb,p,f.rgb,at(u,v))
    }
    if(fit<12 || fit/seen<.77 || error/fit>41)continue
    const score=error/fit+35*(1-fit/seen)+.9*(Math.abs(dx-dx0)+Math.abs(dy-dy0))
    if(!best||score<best.score)best={f,a,dx,dy,score}
  }
  return best
}
function sample(ref,x,y){
  const u=x-ref.dx,v=y-ref.dy
  return valid(u,v) ? at(u,v) : -1
}
function coveredByPerson(f,p){
  return f.objects.some((a)=>!a.kind && a.score>.24 && a.mask[p]>145)
}
function samePosePatch(cur,d,left,right){
  const alpha=new Uint8Array(count)
  let head=0,loss=0,person=0,foreign=0
  const yMax=Math.min(63,Math.floor(Math.max(left.a.y+left.dy*8+left.a.h*.46,
    right.a.y+right.dy*8+right.a.h*.46)/8))
  for(let y=0;y<=yMax;y++) for(let x=0;x<N;x++){
    const p=at(x,y),a=sample(left,x,y),b=sample(right,x,y)
    if(a<0||b<0||left.a.mask[a]<166||right.a.mask[b]<166||
       colorError(left.f.rgb,a,right.f.rgb,b)>40||
       coveredByPerson(left.f,a)||coveredByPerson(right.f,b))continue
    head++
    const blocked=coveredByPerson(cur,p)
    if(d.mask[p]>=130 && !blocked)continue
    if(colorError(cur.rgb,p,left.f.rgb,a)<29 || colorError(cur.rgb,p,right.f.rgb,b)<29)continue
    loss++
    if(blocked) person++
    // A near view of a hand may not produce a person instance; look for new
    // warm foreground in missing pixels, not skin in the original pet itself.
    const i=4*p,j=4*a,k=4*b
    if(cur.rgb[i]-cur.rgb[i+2]>=23 &&
       cur.rgb[i]-cur.rgb[i+2]-Math.max(left.f.rgb[j]-left.f.rgb[j+2],right.f.rgb[k]-right.f.rgb[k+2])>=13) foreign++
  }
  if(loss<5 || loss/head<.12 || person+foreign<Math.ceil(loss*.40)) return
  const r = left.score <= right.score ? left : right
  // Copy a coherent, observed head region from the best-aligned neighbour,
  // not isolated ear fragments. Feather the join towards the current body.
  let full=0
  for(let y=0;y<=Math.min(63,yMax+2);y++) for(let x=0;x<N;x++){
    const p=at(x,y), q=sample(r,x,y)
    if(q<0 || r.a.mask[q]<160 || coveredByPerson(r.f,q))continue
    if(y<=yMax) full++
    alpha[p]=y<=yMax ? 255 : y===yMax+1 ? 170 : 75
  }
  if(full<1 || head/full<.60)return
  return {alpha, donor:r.f, dx:r.dx, dy:r.dy, loss}
}

export function scanOcclusion(frames) {
  const found=[]
  for(let i=1;i<frames.length-1;i++){
    const cur=frames[i], d=sole(cur)
    if(!d || !cur.rgb || d.score<.25) continue
    const l=[],r=[]
    for(let j=Math.max(0,i-5);j<Math.min(frames.length,i+6);j++){
      if(j===i)continue
      const ref=reference(cur,d,frames[j],j<i?-1:1)
      if(ref)(j<i?l:r).push(ref)
    }
    // Prefer the best-aligned, visibly complete neighbour on each side.
    let best
    for(const a of l) for(const b of r){
      const patch=samePosePatch(cur,d,a,b)
      if(!patch)continue
      const score=patch.loss-0.2*(a.score+b.score)-6*(b.f.t-a.f.t)
      if(!best||score>best.score)best={...patch,score,index:i}
    }
    if(best)found.push(best)
  }
  // Never reconstruct a prolonged event: at most 2 sampled frames and at most 0.18 s.
  for(let i=0;i<found.length;){
    let j=i+1
    while(j<found.length&&found[j].index===found[j-1].index+1)j++
    const end=frames[found[j-1].index+1].t
    const safe=j-i<=2 && end-frames[found[i].index].t<=.18001
    for(let k=i;k<j;k++)found[k].patchable=safe
    i=j
  }
  return found
}

export function chooseOcclusionPlan(frames, hits, mode) {
  if(!hits.length)return {frames,repairs:[],hits,trimmed:false}
  if(mode==='repair')return {frames,repairs:hits.filter(x=>x.patchable),hits,trimmed:false}
  if(mode!=='avoid')return {frames,repairs:[],hits,trimmed:false}
  // Only trim from one end; never remove interior frames and join two disconnected actions.
  const before=frames.slice(0,hits[0].index)
  const after=frames.slice(hits.at(-1).index+1)
  const kept=before.length>=after.length?before:after
  return kept.length>=Math.max(4,Math.ceil(frames.length*.75))
    ? {frames:kept,repairs:[],hits,trimmed:true}
    : {frames,repairs:[],hits,trimmed:false}
}
