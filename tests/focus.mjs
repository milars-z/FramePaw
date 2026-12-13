import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const b=await chromium.launch({channel:'chrome',headless:true})
fs.mkdirSync('.cache',{recursive:true})
try{
 const p=await b.newPage({viewport:{width:390,height:844}})
 p.setDefaultTimeout(25000)
 await p.goto(process.env.FRAMEPAW_URL||'http://127.0.0.1:8767/')
 await p.click('[data-demo=solo]')
 await p.waitForSelector('#targets button')
 assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
 const pos=await p.evaluate(()=>{
   const c=document.querySelector('#mask'),r=c.getBoundingClientRect(),a=c.getContext('2d').getImageData(0,0,c.width,c.height).data
   const samples=[]
   for(let j=0;j<a.length;j+=4)if(a[j+3]>90&&a[j+3]<155)samples.push([j/4%c.width,Math.floor(j/4/c.width)])
   const mid=samples[Math.floor(samples.length*.19)]
   return {x:mid[0]*r.width/c.width,y:mid[1]*r.height/c.height}
 })
 await p.locator('#mask').click({position:pos})
 assert.equal(await p.inputValue('#view'),'face')
 await p.click('[data-style=pixel]')
 await p.click('summary')
 await p.fill('#from','0.40');await p.fill('#to','1.90');await p.click('#bounce')
 await p.selectOption('#fps','12')
 await p.click('#make')
 await p.waitForSelector('#result')
 const summary=await p.innerText('#summary')
 console.log(summary)
 assert(summary.startsWith('34 帧'))
 const [gif]=await Promise.all([p.waitForEvent('download'),p.click('#save')])
 await gif.saveAs('.cache/face.gif')
}finally{await b.close()}
