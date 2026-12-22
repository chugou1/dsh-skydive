import test from 'node:test';
import assert from 'node:assert/strict';
import {cursorMove,linkCursorMoves,CURSOR_CURVES,sampleCurveVelocity} from '../assets/cursor/index.js';

const viewport={width:1440,height:1080};
const a={x:100,y:100}, b={x:1100,y:120}, c={x:1100,y:720};
const near=(x,y,eps=1e-6)=>assert.ok(Math.abs(x-y)<eps,x+' != '+y);
const leg=(from,to,start,options={})=>cursorMove({motion:'route',viewport,from,to,start,duration:1,arc:0,...options});

test('显式路线的时长不随距离改变',()=>{
  for(const [from,to,curve,frames] of [
    [a,b,'strike',22],[b,c,'strike',22],[{x:1540,y:90},a,'approach',19],
  ]){
    const move=cursorMove({motion:'route',viewport,from,to});
    assert.equal(move.motion,'route');
    near(move.sfx.duration_sec,frames/30);
    assert.deepEqual(move.sfx.velocity_curve,sampleCurveVelocity(CURSOR_CURVES[curve]));
    const last=move(2);
    assert.equal(last.x,to.x);assert.equal(last.y,to.y);
    assert.equal(last.tiltDeg,0);
    assert.equal(last.scale,1);
  }
  assert.equal(cursorMove({viewport,from:a,to:b,motion:'auto'}).motion,'flight');
  assert.equal(cursorMove({viewport,from:a,to:b,motion:'auto',curve:'approach'}).motion,'classic');
  assert.equal(cursorMove({viewport,from:a,to:a})(.5).x,a.x);
});

test('a free transition matches incoming and outgoing velocity, preserves contacts and can seek backwards',()=>{
  const contact={x:530,y:108,at:.3};
  const left=leg(a,b,1,{via:[contact],carry:[0,.65],toTiltDeg:176});
  const right=leg(b,c,2,{carry:[.82,0],fromTiltDeg:-175});
  const combined=linkCursorMoves([left,right],{blendSec:.15});
  for(const t of [1,1.3,1.7,1.849,2.151,2.5,3]){
    const ref=t<2?left:right;
    for(const k of ['x','y','size','scale'])near(combined(t)[k],ref(t)[k]);
  }
  for(const t of [1.85,2.15]){
    const dt=1e-5;
    for(const k of ['x','y','tiltDeg']){
      const before=(combined(t)[k]-combined(t-dt)[k])/dt;
      const after=(combined(t+dt)[k]-combined(t)[k])/dt;
      near(before,after,.15);
    }
  }
  const poses=Array.from({length:601},(_,i)=>combined(1+i/300));
  for(let j=600;j>0;j--){
    assert.deepEqual(poses[j],combined(1+j/300));
    assert.ok(Math.abs(poses[j].tiltDeg-poses[j-1].tiltDeg)<4);
    assert.ok(Number.isFinite(combined.centerAt(1+j/300).x));
  }
  assert.equal(combined.sfx.duration_sec,2);
  assert.equal(combined.sfx.at_sec,1);
  assert.equal(Math.max(...combined.sfx.velocity_curve),1);
  assert.equal(combined.sfx.velocity_curve.length,25);
  assert.throws(()=>combined(NaN));
});

test('invalid seams and overlapping passes fail at construction',()=>{
  const ab=leg(a,b,0),bc=leg(b,c,1);
  for(const bad of [[],[ab],[ab,leg(b,c,.9)],[ab,leg(a,c,1)],[ab,leg(b,c,1,{size:22})]])
    assert.throws(()=>linkCursorMoves(bad));
  for(const bad of [-.2,NaN,[],[.2,.3],1.5])
    assert.throws(()=>linkCursorMoves([ab,bc],{blendSec:bad}));
  const late=leg(a,b,0,{via:[{x:1090,y:120,at:.94}]});
  assert.throws(()=>linkCursorMoves([late,bc],{blendSec:.1}),/定时途经点/);
  assert.doesNotThrow(()=>linkCursorMoves([late,bc],{blendSec:.035}));
  assert.throws(()=>linkCursorMoves([ab,bc,leg(c,a,2)],{blendSec:[.7,.4]}));
});
