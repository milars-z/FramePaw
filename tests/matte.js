import test from 'node:test'
import assert from 'node:assert/strict'
import { petMatte } from '../src/matte.js'
const at = (x,y) => y*64+x
const paint = (a,x0,y0,x1,y1,v=230) => {
  for(let y=y0; y<=y1; y++) for(let x=x0; x<=x1; x++) a[at(x,y)]=v
}
const pet = (mask) => ({mask,x:80,y:80,w:80,h:80})
test('rescues connected confident tail pixels outside a tight box, not weak or detached regions', () => {
  const mask = new Uint8Array(4096)
  paint(mask,10,10,19,19)
  paint(mask,20,15,23,15)
  paint(mask,21,10,21,10,153)
  paint(mask,21,22,23,22)
  const p = petMatte(pet(mask))
  assert.equal(p.alpha[at(22,15)],230)
  assert.equal(p.alpha[at(23,15)],0)
  assert.equal(p.alpha[at(21,10)],0)
  assert.equal(p.alpha[at(21,22)],0)
  assert.equal(p.right,184)
})
test('fills a pinhole but leaves larger and open gaps unchanged', () => {
  const mask = new Uint8Array(4096)
  paint(mask,10,10,19,19)
  paint(mask,12,12,12,12,0)
  paint(mask,15,12,16,13,0)
  paint(mask,12,17,12,19,0)
  const p = petMatte(pet(mask))
  assert.equal(p.alpha[at(12,12)],230)
  assert.equal(p.alpha[at(15,12)],0)
  assert.equal(p.alpha[at(12,17)],0)
  assert.equal(mask[at(12,12)],0)
})
