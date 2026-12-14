// A separate foreground layer for a nearby occluder, not a reconstruction of the animal.
const N=64, cells=N*N
const idx=(x,y)=>64*y+x
const xOf=p=>p%N, yOf=p=>p>>6
function around(p, fn) {
  if(xOf(p)>0)fn(p-1)
  if(xOf(p)<63)fn(p+1)
  if(yOf(p)>0)fn(p-64)
  if(yOf(p)<63)fn(p+64)
}
function flood(seed, allowed, limit=Infinity) {
  const out=new Uint8Array(cells), dist=new Uint8Array(cells), q=[]
  for(let p=0;p<cells;p++) if(seed[p]&&allowed[p]) {out[p]=1;q.push(p)}
  for(let i=0;i<q.length;i++) {
    const p=q[i]
    if(dist[p]>=limit)continue
    around(p,v=>{if(!allowed[v]||out[v])return;out[v]=1;dist[v]=dist[p]+1;q.push(v)})
  }
  return out
}
const colorDiff=(a,p,b,q)=>(
 Math.abs(a[4*p]-b[4*q])+Math.abs(a[4*p+1]-b[4*q+1])+Math.abs(a[4*p+2]-b[4*q+2])
)/3
const skin=(rgb,p)=>{
 const i=4*p,r=rgb[i],g=rgb[i+1],b=rgb[i+2]
 return r>=68&&r<=241&&r-g>=12&&r-b>=15&&g-b<.70*(r-g)+11
}
function refFor(frames,i,track) {
 const current=frames[i]
 let best
 for(let j=Math.max(0,i-7);j<Math.min(frames.length,i+8);j++){
  const f=frames[j],dt=Math.abs(f.t-current.t),d=f.selected[0]
  if(f.shot!==current.shot||dt>.52||f.selected.length!==1||!d||!f.rgb||
      d.recovered||d.interactionRecovered||d.track!==track||d.score<.30)continue
  let overlap=0
  for(const h of f.objects??[]) if(!h.kind&&h.score>=.27){
   for(let p=0;p<cells;p++) {
    const x=xOf(p)*8+4,y=yOf(p)*8+4
    if(x>d.x-2&&x<d.x+d.w+2&&y>d.y-8&&y<d.y+d.h*.57&&h.mask[p]>157)overlap++
   }
  }
  const score=d.score+.008*Math.sqrt(d.area||0)-dt*.34-Math.min(.4,overlap*.006)
  if(!best||score>best.score)best={f,d,score}
 }
 return best
}
function personMask(f) {
 const m=new Uint8Array(cells)
 for(const a of f.objects??[]) if(!a.kind&&a.score>=.27) {
  const cutoff=a.score>=.42?157:179
  for(let p=0;p<cells;p++) if(a.mask[p]>=cutoff)m[p]=1
 }
 return m
}
function recoverBody(cur, ref, person) {
 const a=ref.d, mask=new Uint8Array(cells), seed=new Uint8Array(cells)
 let expected=0
 for(let p=0;p<cells;p++) {
  if(a.mask[p]<157)continue
  const x=xOf(p),y=yOf(p), h=(y*8+4-a.y)/a.h,w=(x*8+4-a.x)/a.w
  if(h>.48&&h<.92)expected++
  let min=999
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   const xx=x+dx,yy=y+dy
   if(xx<0||xx>=N||yy<0||yy>=N)continue
   const q=idx(xx,yy)
   if(a.mask[q]>=164)min=Math.min(min,colorDiff(cur.rgb,p,ref.f.rgb,q))
  }
  if(min>21||person[p]&&min>10) continue
  mask[p]=1
  if(h>.48&&h<.92&&w>.15&&w<.85&&min<15)seed[p]=1
 }
 const component=flood(seed,mask)
 const area=component.reduce((s,x)=>s+x,0)
 if(area<Math.max(18,expected*.66))return
 return {...a, t:cur.t, area, mask:Uint8Array.from(component,v=>v*232), recovered:true, interactionRecovered:true, face:null}
}
function localOccluder(f,d,ref,person) {
 const a=ref.d, cx=a.x+a.w*.52,cy=a.y+a.h*.23,
   rx=Math.max(15,a.w*.63),ry=Math.max(16,a.h*.39)
 const roi=new Uint8Array(cells), possible=new Uint8Array(cells), seed=new Uint8Array(cells)
 const nearDog=flood(Uint8Array.from(d.mask,v=>v>=153),new Uint8Array(cells).fill(1),3)
 for(let p=0;p<cells;p++){
  const x=xOf(p)*8+4,y=yOf(p)*8+4
  const inside=x>=a.x-25&&x<=a.x+a.w+65&&y>=a.y-40&&y<=a.y+a.h*.72
  if(!inside)continue
  const same=colorDiff(f.rgb,p,ref.f.rgb,p)<10
  const handColor=skin(f.rgb,p)
  const personBacked=person[p]&&handColor&&(!a.mask[p]||!same||d.mask[p]<145)
  const sideSkin=handColor && (person[p]||!same || ref.f===f) && !(d.mask[p]>=161&&same)
  if(!personBacked&&!sideSkin)continue
  possible[p]=1
  const outside=x<a.x-4||x>a.x+a.w+5||y<a.y-6
  if(personBacked||outside&&sideSkin)seed[p]=1
  const inHead=((x-cx)/rx)**2+((y-cy)/ry)**2<=1
  if(inHead&&nearDog[p]&&(a.mask[p]>105 || d.mask[p]>100))roi[p]=1
 }
 const lik=flood(seed,possible,12), contact=new Uint8Array(cells)
 let area=0, strong=0
 for(let p=0;p<cells;p++) if(roi[p]&&lik[p]){
   contact[p]=1;area++
   if(person[p])strong++
 }
 // Pure color is deliberately more conservative than a positive person mask.
 if(area<3||(!strong&&area<6))return
 const selected=flood(contact,lik,6)
 const outer=new Uint8Array(cells).fill(255)
 for(let p=0;p<cells;p++) if(selected[p]&&!contact[p]){
   let degree=0
   around(p,q=>{degree+=selected[q]})
   outer[p]=degree<=1?100:degree===2?172:255
 }
 const alpha=new Uint8Array(cells)
 for(let p=0;p<cells;p++)if(selected[p])alpha[p]=outer[p]
 return alpha
}

export function sceneInteraction(frames, ids) {
 if(ids.size!==1)return {interactions:0,recovered:0}
 const [track]=ids
 let interactions=0,recovered=0
 for(let i=0;i<frames.length;i++){
  const f=frames[i]
  if(!f.rgb||f.selected.length>1||f.selected[0]?.track&&f.selected[0].track!==track)continue
  const ref=refFor(frames,i,track)
  if(!ref)continue
  const person=personMask(f)
  let d=f.selected[0]
  if(!d){
   d=recoverBody(f,ref,person)
   if(!d)continue
   f.selected.push(d);recovered++
  }
  const mask=localOccluder(f,d,ref,person)
  if(!mask)continue
  f.interactionMask=mask
  interactions++
 }
 return {interactions,recovered}
}
