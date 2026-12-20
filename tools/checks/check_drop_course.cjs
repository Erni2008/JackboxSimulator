'use strict';
const assert=require('node:assert/strict');
const esbuild=require('../../web3d/node_modules/esbuild');
const result=esbuild.buildSync({entryPoints:[require.resolve('../../web3d/src/games/race/drop-course.ts')],
  write:false,bundle:true,platform:'node',format:'cjs'});
const mod={exports:{}};
new Function('module',result.outputFiles[0].text)(mod);
const {DropCourse,END}=mod.exports;
for(let seed=1;seed<=256;seed++){
  const c=new DropCourse(seed*93239);
  for(const gate of c.gates){
    assert(gate.blocks.length>=9);
    assert(gate.fits(gate.x,gate.y,0));
    assert(!gate.fits(0,0,0));
  }
  // Sample controls at 30Hz, independent of fixed 120Hz collision steps.
  for(let i=0;i<900&&c.depth<END;i++){
    const g=c.gates[c.cleared],x=((g?.x??0)-c.x)*4,y=((g?.y??0)-c.y)*4;
    for(let n=0;n<4;n++)c.step(1/120,x,y);
  }
  assert.equal(c.depth,END,'seed '+seed);
  assert.equal(c.misses,0,'seed '+seed);
}
console.log('PASS: 256 generated shafts, varied obstacles, 30 Hz steering');

const practice=new DropCourse(17,true);
for(let i=0;i<7;i++){
  const g=practice.gates[i];
  practice.speed=34;
  practice.x=g.x;practice.y=g.y;practice.depth=g.depth-.01;
  practice.step(1/120,0,0);
}
assert.deepEqual([practice.perfect,practice.streak,practice.best],[7,7,7]);
practice.depth=126;practice.x=practice.y=0;
practice.step(1/120,0,0);
assert.deepEqual([practice.perfect,practice.streak,practice.best],[4,0,7]);
console.log('PASS: streak resets, personal best retained, no duplicate gates');

const dive=new DropCourse(3);
for(let i=0;i<120;i++)dive.step(1/120,0,0);
assert.deepEqual([dive.speed,Math.round(dive.depth*10)],[15,75]);
dive.depth=207.9;dive.cleared=12;dive.x=4;
dive.step(1/120,0,0);
assert.deepEqual([dive.depth,dive.speed,dive.misses],[0,0,1]);

const slide=new DropCourse(31);
slide.gates[0].blocks.splice(0,99,{x:0,y:0,d:10,w:2,h:4,l:2});
slide.depth=10;slide.speed=20;slide.x=1.34;slide.vx=-8;
slide.step(1/120,-1,1);
assert(Math.abs(slide.x-1.3)<1e-7&&slide.y>0&&slide.depth>10&&slide.misses===0);
slide.vx=10;slide.x=1.27;slide.depth=8.99;
slide.step(1/120,1,0);
assert.equal(slide.misses,1);
console.log('PASS: side slide and swept top impact');

for(const fps of [30,60,90,120,144]){
  const c=new DropCourse(9);
  for(let i=0;i<fps/2;i++)c.step(1/fps,1,1);
  assert(Math.abs(c.x-11.5*(.5-(1-Math.exp(-16))/32)/Math.sqrt(2))<1e-6);
  assert.equal(c.x,c.y);
  c.step(.025,-1,-1);
  assert(c.vx<0&&c.vy<0);
}
for(const reverse of [false,true]){
  const c=new DropCourse(1);
  const walls=[{x:2,y:0,d:15,w:2,h:6,l:2},{x:0,y:2,d:15,w:6,h:2,l:2}];
  c.gates[0].blocks.splice(0,99,...(reverse?walls.reverse():walls));
  c.depth=16.1;c.cleared=1;c.speed=34;c.x=c.y=.68;c.vx=c.vy=8;
  c.step(1/120,1,1);
  assert(Math.abs(c.x-.7)<1e-7&&Math.abs(c.y-.7)<1e-7);
  assert.equal(c.misses,0);
  c.depth=17.71;c.step(1/120,1,1);
  assert(c.x>.7&&c.y>.7);
}
console.log('PASS: frame-rate consistency, reversal, corners, body clearance');
for(const [level,seed] of [[1,4731],[2,28813],[3,70347]]){
  const c=new DropCourse(seed,false,level);
  for(let i=0;i<1200&&c.depth<END;i++){
    const g=c.gates[c.cleared];
    c.step(1/120,((g?.x??0)-c.x)*5,((g?.y??0)-c.y)*5);
  }
  assert.deepEqual([c.depth,c.misses],[END,0],'level '+level);
}
console.log('PASS: all three solo routes');

const rock={x:0,y:0,d:10,w:4,h:4,l:2};
mod.exports.carve(rock,15);
assert(!mod.exports.hits(rock,2.1,2.1));
assert(mod.exports.hits(rock,1,1));
const graze=new DropCourse(3);
graze.gates[0].blocks.splice(0,99,rock);
graze.x=graze.y=2.1;graze.depth=8.95;graze.speed=34;
graze.step(1/120,0,0);
assert.equal(graze.misses,0);
for(let i=0;i<6;i++)graze.step(1/120,-1,-1);
assert(!mod.exports.hits(rock,graze.x,graze.y));
assert.equal(graze.misses,0);
console.log('PASS: clear rock corners and sloped side contact');
const {inPool,POOL,HALF}=mod.exports;
const edge=POOL/Math.SQRT2-HALF;
assert(inPool(edge,-edge));
assert(!inPool(edge+.01,-edge));
assert(inPool(1.8,0));
assert(!inPool(1.8,1.8));
console.log('PASS: circular landing boundary');
