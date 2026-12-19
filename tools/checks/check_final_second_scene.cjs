'use strict';
// Run with Node. Track the actual canvas commands without depending on private game artwork.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const digits={textContent:'00,00',dataset:{kind:'time'}};
const paints=[],clears=[];
let update,resize,tiles=0;
function context(){
  return {
    createLinearGradient(){return {addColorStop(){}}},setTransform(){},
    beginPath(){},closePath(){},lineTo(){},moveTo(){},stroke(){},fill(){},fillRect(){},arc(){},fillText(){},
    drawImage(tile,x){paints.push([tile.id,x]);},clearRect(...args){clears.push(args);}
  };
}
const canvas={clientWidth:320,getContext:context,parentElement:{classList:{add(){}}}};
const document={
  getElementById:id=>id==='fsec-digits'?digits:canvas,
  createElement:()=>({id:++tiles,getContext:context})
};
class ResizeObserver {constructor(fn){resize=fn}observe(){}}
class MutationObserver {constructor(fn){update=fn}observe(){}}
const file=require('node:path').resolve(__dirname,'../../web/final-second-scene.js');
vm.runInNewContext(fs.readFileSync(file,'utf8'),{
  document,window:{devicePixelRatio:2,ResizeObserver},MutationObserver,ResizeObserver,faT:a=>a
});
function set(value,kind='time'){
  paints.length=clears.length=0;
  digits.textContent=value;digits.dataset.kind=kind;update();
}
assert.equal(canvas.width,744);
assert.equal(tiles,1);
set('00,01');
assert.deepEqual(paints,[[2,475]]);
assert.deepEqual(clears,[[475,0,104,204]]);
set('00,01');assert.equal(paints.length,0);
set('12,34');assert.equal(paints.length,4);
set('––,––');assert.equal(paints.length,4);
assert.equal(new Set(paints.map(([id])=>id)).size,1);
set('3','count');assert.deepEqual(clears,[[0,0,744,204]]);
assert.equal(paints.length,1);assert.equal(paints[0][1],320);
set('00,00');assert.deepEqual(clears,[[0,0,744,204]]);
const created=tiles;
canvas.clientWidth=560;resize();
assert.equal(canvas.width,1488);assert.equal(tiles,created+1);
resize();assert.equal(tiles,created+1);
console.log('PASS: cached digits, partial redraw, blind display, countdown and density changes');
