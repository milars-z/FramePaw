// Small single-origin APNG encoder. Each frame is its own RGBA zlib stream.
const PNG=new Uint8Array([137,80,78,71,13,10,26,10])
const table=Uint32Array.from({length:256},(_,i)=>{
 let c=i
 for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1
 return c>>>0
})
const data=(size,set)=>{
 const a=new Uint8Array(size)
 set(new DataView(a.buffer),a)
 return a
}
function chunk(name,payload){
 const names=Uint8Array.from(name,c=>c.charCodeAt(0))
 let crc=0xffffffff
 for(const a of [names,payload])for(const v of a)crc=table[(crc^v)&255]^(crc>>>8)
 return [data(4,v=>v.setUint32(0,payload.length)),names,payload,data(4,v=>v.setUint32(0,(crc^0xffffffff)>>>0))]
}
export async function encodeAPNG(frames,opt,check,progress){
 const n=frames.length,s=opt.size
 const orders=Array.from({length:n},(_,i)=>i)
 if(opt.bounce) for(let i=n-2;i>0;i--)orders.push(i)
 const parts=[PNG,...chunk('IHDR',data(13,(v,a)=>{v.setUint32(0,s);v.setUint32(4,s);a[8]=8;a[9]=6})),
  ...chunk('acTL',data(8,v=>{v.setUint32(0,orders.length);v.setUint32(4,0)}))]
 let sequence=0
 for(let i=0;i<orders.length;i++){
  check?.()
  const rgba=frames[orders[i]], row=s*4, buf=new Uint8Array((row+1)*s)
  for(let y=0;y<s;y++){
   const from=y*row,to=y*(row+1)
   buf[to]=1 // Sub filter: compare each channel to the prior pixel in its row.
   for(let x=0;x<row;x++)buf[to+1+x]=rgba[from+x]-(x<4?0:rgba[from+x-4])
  }
  const compressed=new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
  check?.()
  parts.push(...chunk('fcTL',data(26,v=>{
   v.setUint32(0,sequence++);v.setUint32(4,s);v.setUint32(8,s);v.setUint16(20,25+(i===opt.hold?3*opt.fps:0));v.setUint16(22,25*opt.fps)
  })))
  if(!i)parts.push(...chunk('IDAT',compressed))
  else parts.push(...chunk('fdAT',data(4+compressed.length,(v,a)=>{v.setUint32(0,sequence++);a.set(compressed,4)})))
  progress?.(i+1,orders.length)
 }
 parts.push(...chunk('IEND',new Uint8Array()))
 return {blob:new Blob(parts,{type:'image/png'}),count:orders.length,same:false}
}
