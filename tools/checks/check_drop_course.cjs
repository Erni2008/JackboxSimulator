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
    gate.pose(gate.depth);
    assert(gate.fits(gate.x,gate.y));
    assert(!gate.fits(gate.x+gate.half*1.5,gate.y));
    if(gate.sector===0)assert(!gate.fits(gate.x+gate.half*.8,gate.y+gate.half*.8));
    gate.pose(0);
  }
  // Sample controls at 30Hz, independent of fixed 120Hz collision steps.
  for(let i=0;i<900&&c.depth<END;i++){
    const g=c.gates[c.cleared],x=g?(g.x-c.x)*4:0,y=g?(g.y-c.y)*4:0;
    for(let n=0;n<4;n++)c.step(1/120,x,y);
  }
  assert.equal(c.depth,END,'seed '+seed);
  assert.equal(c.misses,0,'seed '+seed);
}
console.log('PASS: 256 generated shafts, 3072 gates, 30 Hz steering');

const practice=new DropCourse(17);
for(let i=0;i<7;i++){
  const g=practice.gates[i];
  g.pose(g.depth);
  practice.x=g.x;practice.y=g.y;practice.depth=g.depth-.01;
  practice.step(1/120,0,0);
}
assert.deepEqual([practice.perfect,practice.streak,practice.best],[7,7,7]);
practice.depth=127.99;practice.x=practice.y=5.5;
practice.step(1/120,0,0);
assert.deepEqual([practice.perfect,practice.streak,practice.best],[4,0,7]);
console.log('PASS: streak resets, personal best retained, no duplicate gates');
