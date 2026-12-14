import test from 'node:test'
import assert from 'node:assert/strict'
import { inflateSync } from 'node:zlib'
import { sceneInteraction } from '../src/interaction.js'
import { encodeAPNG } from '../src/apng.js'
const k=(x,y)=>64*y+x
const img=(t,{hand=false,far=false,shirt=false,vanish=false,shot=0}={})=>{
 const d={x:144,y:96,w:160,h:272,mask:new Uint8Array(4096),area:530,score:.8,track:8,kind:16}
 const human={kind:0,score:.7,mask:new Uint8Array(4096)}
 const rgb=new Uint8Array(4096*4)
 for(let y=0;y<64;y++)for(let x=0;x<64;x++){
   const p=k(x,y)
   const hasPet=x>=18&&x<38&&y>=12&&y<46
   const hasHand=(hand||far)&&x>=(far?45:29)&&x<55&&y>=14&&y<20
   if(hasPet&&!hasHand)d.mask[p]=235
   if(hasHand)human.mask[p]=230
   rgb.set(hasHand?(shirt?[37,46,63,255]:[180,119,92,255]):hasPet?[83,53,33,255]:[70,90,80,255],p*4)
 }
 return {shot,t,rgb,selected:vanish?[]:[d],objects:[human]}
}
test('keep the close occluder, not a remote arm or a non-contact frame',()=>{
 const frames=[img(0),img(.125,{hand:true}),img(.25,{far:true}),img(.375)]
 assert.deepEqual(sceneInteraction(frames,new Set([8])),{interactions:1,recovered:0})
 assert(frames[1].interactionMask[k(31,16)]>100)
 assert.equal(frames[1].interactionMask[k(54,16)],0)
 assert.equal(frames[2].interactionMask,undefined)
})
test('do not add background clothing merely because a person mask overlaps the head',()=>{
 const frames=[img(0),img(.125,{hand:true,shirt:true}),img(.25)]
 assert.equal(sceneInteraction(frames,new Set([8])).interactions,0)
})
test('do not retain a person on their own or across a shot',()=>{
 const frames=[img(0),img(.125,{hand:true,vanish:true,shot:1})]
 assert.deepEqual(sceneInteraction(frames,new Set([8])),{interactions:0,recovered:0})
 assert.equal(frames[1].interactionMask,undefined)
})
test('short missed instance can retain visible body and a close hand',()=>{
 const frames=[img(0),img(.125,{vanish:true,hand:true}),img(.25)]
 const stats=sceneInteraction(frames,new Set([8]))
 assert.equal(stats.recovered,1)
 assert.equal(stats.interactions,1)
 assert(frames[1].selected[0].mask[k(25,35)]>160)
 assert.equal(frames[1].selected[0].mask[k(59,30)],0)
})
test('APNG has separate decodable frames and fractional alpha',async()=>{
 const opts={size:1,fps:12,bounce:false}
 const frame=[Uint8Array.of(14,61,28,197),Uint8Array.of(27,35,44,59)]
 const out=await encodeAPNG(frame,opts)
 const raw=Buffer.from(await out.blob.arrayBuffer())
 assert.equal(raw.toString('ascii',1,4),'PNG')
 const names=[],streams=[]
 for(let p=8;p<raw.length;){
  const n=raw.readUInt32BE(p)
  const name=raw.toString('ascii',p+4,p+8)
  const payload=raw.subarray(p+8,p+8+n)
  names.push(name)
  if(name==='IDAT'||name==='fdAT')streams.push(inflateSync(name==='fdAT'?payload.subarray(4):payload))
  p+=12+n
 }
 assert.deepEqual(names,['IHDR','acTL','fcTL','IDAT','fcTL','fdAT','IEND'])
 assert.deepEqual(streams.map(b=>Array.from(b)),frame.map(a=>[1,...a]))
 assert.equal(out.count,2)
})
