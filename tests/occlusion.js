import test from 'node:test'
import assert from 'node:assert/strict'
import { scanOcclusion,chooseOcclusionPlan } from '../src/occlusion.js'
const index=(x,y)=>64*y+x
function sample(t,{hidden=false,shot=0,headMoved=false,track=1}={}){
 const mask=new Uint8Array(4096),person=new Uint8Array(4096),rgb=new Uint8Array(4096*4)
 for(let y=0;y<64;y++)for(let x=0;x<64;x++){
   const p=index(x,y), body=x>=18&&x<40&&y>=19&&y<48
   const head=x>=21&&x<37&&y>=14&&y<19
   const cover=hidden&&head
   if(body||(head&&!hidden&&!headMoved))mask[p]=235
   if(cover)person[p]=230
   rgb.set(cover?[170,100,65,255]:(headMoved&&head)?[135,135,135,255]:(body||head)?[140+x,145,150,255]:[40,50,65,255],p*4)
 }
 const d={x:144,y:hidden||headMoved?152:112,w:176,h:hidden||headMoved?232:272,track,kind:15,score:.8,mask}
 return {t,shot,selected:[d],objects:[d,{kind:0,score:.7,mask:person}],rgb}
}
test('detects a short, supported occlusion and preserves frame count in repair mode',()=>{
 const f=Array.from({length:25},(_,i)=>sample(i/10,{hidden:i===21}))
 const hits=scanOcclusion(f)
 assert.deepEqual(hits.map(h=>h.index),[21])
 assert.equal(chooseOcclusionPlan(f,hits,'avoid').frames.length,21)
 const repaired=chooseOcclusionPlan(f,hits,'repair')
 assert.equal(repaired.frames.length,25)
 assert.equal(repaired.repairs.length,1)
 assert.equal(repaired.repairs[0].alpha[index(25,16)],255)
 assert.equal(repaired.repairs[0].alpha[index(25,32)],0)
})
test('does not mistake a neutral background change or another shot for an occluder',()=>{
 const turn=Array.from({length:25},(_,i)=>sample(i/10,{headMoved:i===21}))
 const cut=Array.from({length:25},(_,i)=>sample(i/10,{hidden:i===21,shot:+(i>=22)}))
 assert.equal(scanOcclusion(turn).length,0)
 assert.equal(scanOcclusion(cut).length,0)
})
test('never splices out a middle interval or repairs a long event',()=>{
 const f=Array.from({length:25},(_,i)=>sample(i/12,{hidden:i>=10&&i<=12}))
 const hits=scanOcclusion(f)
 assert.equal(hits.length,3)
 assert.equal(chooseOcclusionPlan(f,hits,'avoid').frames.length,25)
 assert.equal(chooseOcclusionPlan(f,hits,'repair').repairs.length,0)
})
