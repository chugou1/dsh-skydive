import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dragSwing} from '../assets/cursor/index.js';

const from={x:260,y:310},to={x:290,y:240},pin={x:0,y:-90};
const via=[{x:740,y:310,hold:0.08},{x:740,y:160}];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' ≠ '+b);

test('one uninterrupted grab covers turns, holds and a final drop',()=>{
  const drag=dragSwing({from,to,pin,via,at:0.4,duration:1.4});
  assert.equal(drag.legs.length,3);
  near(drag.peak,drag.legs[0].peak);
  near(drag.end,4.68);
  const [a,b,c]=drag.legs;
  near(b.start-a.end,0.08);
  near(c.start,b.end);
  for(const t of [a.end,a.end+0.04,b.start,b.end]){
    const q=drag.sample(t);
    assert.equal(q.released,false);
    near(q.x,740);near(q.y,t===b.end?160:310);
    near(q.tiltDeg,0);
    near(q.vx,0);near(q.vy,0);
    near(q.body.angle,drag.sample(t-1e-9).body.angle);
  }
  assert.notEqual(drag.sample(a.end).body.angle,drag.sample(a.end+0.04).body.angle);
  const seq=Array.from({length:340},(_,i)=>drag.sample(i/60));
  for(let i=seq.length-1;i>=0;i--){
    const q=seq[i],{x,y,angle}=q.body;
    assert.deepEqual(drag.sample(i/60),q);
    near(x-pin.y*Math.sin(angle),q.x);near(y+pin.y*Math.cos(angle),q.y);
    assert.equal(q.released,i/60>=drag.end);
    if(i)assert.ok(q.progress>=seq[i-1].progress);
  }
  const held=drag.sample(drag.end);
  near(held.x,to.x);near(held.y,to.y);near(held.body.angle,0);
  assert.deepEqual(held,drag.sample(drag.end+0.5));
});

test('fingertips lead the grip, the lower edge trails and swings back on braking',()=>{
  for(const sign of [-1,1]){
    const d=dragSwing({from,to:{x:from.x+sign*920,y:from.y}});
    for(const t of [1/30,0.2,d.peak]){
      const q=d.sample(t);
      const a=q.tiltDeg*Math.PI/180;
      const tip=q.x+268*146/512*Math.sin(a), wrist=q.x-120*146/512*Math.sin(a);
      const base=q.body.x-123*Math.sin(q.body.angle);
      assert.ok(sign*(tip-q.x)>0&&sign*(q.x-wrist)>0&&sign*(wrist-from.x)>0);
      assert.ok(sign*(q.x-base)>0);
    }
    assert.ok(d.sample(d.end*0.8).body.angle*sign<0);
    const fast=dragSwing({from,to:{x:from.x+sign*220,y:from.y},duration:1});
    const slow=dragSwing({from,to:{x:from.x+sign*220,y:from.y},duration:2});
    assert.ok(Math.abs(fast.sample(fast.peak).body.angle)>Math.abs(slow.sample(slow.peak).body.angle));
  }
});

test('vertical travel is upright and invalid paths are rejected',()=>{
  const d=dragSwing({from,to:{x:260,y:700}});
  for(let i=0;i<61;i++){
    const q=d.sample(i/40);
    near(q.tiltDeg,0);near(q.body.angle,0);
  }
  for(const via of [null,{},[null],[{x:1}],[{x:1,y:1,hold:-1}],[{x:1,y:1,hold:Infinity}]])
    assert.throws(()=>dragSwing({from,via,to}),RangeError);
});

test('连续拖拽按帧松手，时长相加的浮点误差不会多占一帧',()=>{
  for (const fps of [24,25,30,60]) {
    const drag = dragSwing({from,to,pin,via:[{x:740,y:310,hold:3/fps}],
      at:96/fps,duration:27/fps});
    const drop = 153/fps;
    assert.equal(drag.sample(drop-1/fps).released,false);
    assert.equal(drag.sample(drop-1e-8).released,false);
    assert.equal(drag.sample(drop).released,true);
    assert.deepEqual(drag.sample(drop),drag.sample(drag.end));
    assert.equal(drag.sample(126/fps).released,false);
    assert.equal(drag.sample(drop).body.angle,0);
  }
});
