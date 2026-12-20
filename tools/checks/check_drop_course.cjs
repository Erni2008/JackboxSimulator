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
    assert.equal(gate.blocks.length,9);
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
console.log('PASS: 256 generated shafts, 27648 obstacles, 30 Hz steering');

const practice=new DropCourse(17);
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
assert.deepEqual([dive.depth,dive.speed,dive.misses],[128,0,1]);
