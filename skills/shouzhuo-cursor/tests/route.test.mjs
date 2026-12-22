import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cursorMove, cursorSvg, CURSOR_CURVES, sampleCurveVelocity, CURSOR_HOTSPOTS, CURSOR_VIEWBOX } from '../assets/cursor/index.js';

const spec = JSON.parse(readFileSync(new URL('../assets/cursor/cursor-spec.json',import.meta.url)));
const [cx,cy] = spec.motion.flight.centroid, [tx,ty] = CURSOR_HOTSPOTS.arrow;
const axis = Math.atan2(ty-cy,tx-cx);
const near = (a,b,eps=1e-7) => assert.ok(Math.abs(a-b)<eps,`${a} != ${b}`);
const gap = (a,b) => Math.hypot(b.x-a.x,b.y-a.y);
const viewport = {width:1440,height:1080};
const base = {motion:'route',viewport,size:140,from:{x:200,y:310},to:{x:985,y:415},duration:1};
function checkTangent(at,t) {
  const a=at(t-1e-6), b=at(t+1e-6), pose=at(t), c=at.centerAt(t);
  const angle=axis+pose.tiltDeg*Math.PI/180;
  near(Math.cos(angle-Math.atan2(b.y-a.y,b.x-a.x)),1,1e-6);
  near(gap(c,pose),gap({x:cx,y:cy},{x:tx,y:ty})*pose.size*pose.scale/CURSOR_VIEWBOX);
  near(Math.cos(angle-Math.atan2(pose.y-c.y,pose.x-c.x)),1);
}

test('timed passages preserve velocity and heading, including across the angle wrap',()=>{
  const via=[{x:820,y:300,at:0.48},{x:590,y:400},{x:310,y:360,at:0.85}];
  const at=cursorMove({...base,from:{x:1230,y:290},to:{x:180,y:230},start:4,
    fromTiltDeg:null,toTiltDeg:null,via,minScale:0.86});
  for(const p of [via[0],via[2]]) {
    const t=4+p.at, left=at(t-0.0001), q=at(t), right=at(t+0.0001);
    near(gap(p,q),0);
    assert.ok(gap(q,left)>0.03);
    near(gap(q,left)/gap(q,right),1,0.02);
  }
  const poses=[];
  for(let i=1;i<360;i++){
    const t=4+i/360,q=at(t);
    checkTangent(at,t);
    if(poses.length) assert.ok(Math.abs(poses.at(-1).tiltDeg-q.tiltDeg)<5);
    assert.ok(q.scale>=0.86 && q.scale<=1);
    poses.push(q);
  }
  via[0].x=0;
  for(let i=359;i>=1;i--) assert.deepEqual(at(4+i/360),poses[i-1]);
  assert.equal(at.sfx.at_sec,4);
  assert.equal(at.sfx.duration_sec,1);
  assert.equal(at.sfx.velocity_curve.length,25);
  assert.equal(Math.max(...at.sfx.velocity_curve),1);
});

test('a click inherits the arrival heading on release with no pre-rotation',()=>{
  const target={x:999,y:510};
  for(const tilt of [0,15,-30]) {
    const enter=cursorMove({...base,from:{x:-160,y:420},to:target,toTiltDeg:tilt,
      via:[{x:860,y:765},{x:1070,y:633}]});
    const hit=enter(1),release=1+4/30;
    const exit=cursorMove({...base,from:hit,fromTiltDeg:hit.tiltDeg,to:{x:1620,y:205},
      via:[{x:955,y:336}],start:release});
    assert.deepEqual(enter(release),hit);
    assert.deepEqual(exit(release),hit);
    assert.deepEqual(hit,{...target,tiltDeg:tilt,scale:1,size:140});
    for(const [a,b] of [[enter(.999),hit],[hit,exit(release+.001)]]){
      assert.ok(gap(a,b)>0);
      // A resting angle never bends the path. Compare to the same move
      // with an upright arrow, including the first step after release.
      const ref = a === hit
        ? cursorMove({...base,from:target,to:{x:1620,y:205},via:[{x:955,y:336}],start:release})(release+.001)
        : cursorMove({...base,from:{x:-160,y:420},to:target,via:[{x:860,y:765},{x:1070,y:633}]})(.999);
      near(gap(a===hit?b:a,ref),0);
      near(a.tiltDeg,b.tiltDeg,0.01);
    }
    assert.ok(!cursorSvg(hit).transform.includes('NaN'));
  }
});

test('short and long straight routes stay straight without a fixed flight shape',()=>{
  for (const dx of [11,719,720,1100]) {
    const at=cursorMove({...base,to:{x:base.from.x+dx,y:base.from.y},fromTiltDeg:null,toTiltDeg:null});
    assert.equal(at.motion,'route');
    for (let i=0;i<=50;i++){
      const q=at(i/50);
      near(q.y,base.from.y);
      near(q.tiltDeg,-axis*180/Math.PI);
      near(q.scale,1);
      assert.ok(q.x>=base.from.x-1e-6 && q.x<=base.from.x+dx+1e-6);
    }
  }
});

test('targets behind the resting arrow never force a detour or a spin',()=>{
  const from={x:720,y:390};
  for (const bearing of [Math.PI+axis,...Array.from({length:72},(_,i)=>2*Math.PI*i/72)]){
    const to={x:from.x+580*Math.cos(bearing),y:from.y+580*Math.sin(bearing)};
    const at=cursorMove({...base,from,to});
    const poses=Array.from({length:121},(_,i)=>at(i/120));
    const forward=p=>(p.x-from.x)*Math.cos(bearing)+(p.y-from.y)*Math.sin(bearing);
    let length=0;
    for(let i=1;i<=120;i++){
      length+=gap(poses[i],poses[i-1]);
      assert.ok(forward(poses[i]) >= forward(poses[i-1])-1e-7);
      assert.ok(Math.abs(poses[i].tiltDeg)<=18);
      assert.ok(Math.abs(poses[i].tiltDeg-poses[i-1].tiltDeg)<4);
    }
    assert.ok(length < 1.02*gap(from,to));
    near(poses[0].tiltDeg,0);
    near(poses.at(-1).tiltDeg,0);
  }
});

test('route settings validate times, duplicate knots, dimensions and path conflicts',()=>{
  const p={x:600,y:550};
  for (const bad of [{via:null},{via:[base.from]},{via:[{...p,at:1}]},
    {via:[{...p,at:0.4},{...p,x:610,at:0.3}]},{via:[{x:NaN,y:4}]},{path:'s'},
    {minScale:0},{minScale:2},{fromTiltDeg:Infinity},{toTiltDeg:'45'},
    {size:undefined,viewport:undefined},{motion:'auto',via:[p]}]){
    assert.throws(()=>cursorMove({...base,...bad}));
  }
  assert.throws(()=>cursorMove(base)(NaN));
  assert.throws(()=>cursorMove(base).centerAt(Infinity));
});

test('both gesture curves drive position and sound, including on long auto moves and flights',()=>{
  const from={x:120,y:160},to={x:1330,y:160};
  for(const curve of ['approach','strike','exit']){
    const ease=CURSOR_CURVES[curve];
    const expected=sampleCurveVelocity(ease);
    for(const motion of ['classic','auto','route','flight']){
      const at=cursorMove({...base,from,to,motion,curve,arc:0});
      const start=motion==='flight'?at.centerAt(0):at(0);
      for(let i=0;i<=80;i++){
        const q=motion==='flight'?at.centerAt(i/80):at(i/80);
        near((q.x-start.x)/(to.x-from.x),ease.progress(i/80));
      }
      assert.deepEqual(at.sfx.velocity_curve,expected);
    }
    const via=[{x:350,y:400},{x:800,y:80},{x:1040,y:180}];
    const routed=cursorMove({...base,from,to,via,curve});
    assert.deepEqual(routed.sfx.velocity_curve,expected);
    const plain=cursorMove({...base,from,to,curve,arc:-.17});
    const classic=cursorMove({...base,from,to,curve,arc:-.17,motion:'classic'});
    for(let i=0;i<=120;i++)near(gap(plain(i/120),classic(i/120)),0);
  }
});

test('timed contacts bend the clock once, while keeping the gesture and its exact hit',()=>{
  const from={x:80,y:310},to={x:980,y:310};
  const via=[{x:440,y:310,at:.32},{x:530,y:310},{x:890,y:310,at:.7}];
  const strikes=['strike','approach'].map(curve=>cursorMove({...base,from,to,curve,via}));
  for(const at of strikes){
    for(const p of [via[0],via[2]]) {
      const dt=1e-4;
      near(gap(at(p.at),p),0);
      assert.ok(at(p.at+dt).x-at(p.at-dt).x>.01);
      near((at(p.at+dt).x-p.x)/(p.x-at(p.at-dt).x),1,.01);
    }
    for(let i=0;i<300;i++)assert.ok(at((i+1)/300).x>=at(i/300).x);
    assert.deepEqual(at.sfx.velocity_curve,sampleCurveVelocity({progress:t=>(at(t).x-from.x)/900}));
  }
  assert.ok(gap(strikes[0](.12),strikes[1](.12))>100);
});

test('continuous legs can carry speed into a turn without changing duration or adding a stop',()=>{
  const a={x:40,y:100},b={x:440,y:100},c={x:1040,y:100};
  const first=cursorMove({...base,from:a,to:b,curve:'strike',arc:0,carry:[0,.75]});
  const next=cursorMove({...base,from:b,to:c,curve:'strike',arc:0,carry:[.5,0]});
  near((b.x-first(.9999).x)*1e4,300,.5);
  near((next(.0001).x-b.x)*1e4,300,.5);
  for(const bad of [{timing:'keyframes',curve:'strike'},{timing:'wrong'},{carry:[1,1]},{carry:[0,-1]},
    {carry:[]},{maxTiltDeg:NaN},{maxTiltDeg:-4}])assert.throws(()=>cursorMove({...base,...bad}));
});

test('travel faces the local path, keeping the final pose out of a long straight flight',()=>{
  const from={x:1260,y:520},to={x:120,y:520};
  const basic={...base,from,to,heading:'travel',arc:0,curve:'strike',duration:1.5,turnSec:.24};
  const rest=cursorMove({...basic,fromTiltDeg:0,toTiltDeg:0});
  const bank=cursorMove({...basic,fromTiltDeg:0,toTiltDeg:-140});
  const ref=cursorMove({...base,from,to,arc:0,curve:'strike',duration:1.5});
  for(let i=0;i<=150;i++){
    const t=i/100,b=bank(t);
    near(gap(b,ref(t)),0);
    if(t<=1.26)near(b.tiltDeg,rest(t).tiltDeg);
    if(t>.24 && t<1.26)checkTangent(bank,t);
  }
  near(bank(0).tiltDeg,0);
  near(bank(1.5).tiltDeg,-140);
  assert.deepEqual(bank.sfx.velocity_curve,ref.sfx.velocity_curve);
  assert.deepEqual(rest(1.5),{...to,size:140,tiltDeg:0,scale:1});
});

test('路径中段保持切线朝向，接近终点后切换至指定朝向',()=>{
  const path={...base,from:{x:560,y:300},to:{x:380,y:820},via:[{x:520,y:430,at:.4},{x:430,y:660}],
    start:2,duration:1.6,heading:'travel',toTiltDeg:-120,turnSec:.35};
  const at=cursorMove(path);
  near(gap(at(2.4),path.via[0]),0);
  const poses=Array.from({length:97},(_,j)=>at(2+j/60));
  for(let j=95;j>=1;j--){
    const q=poses[j], l=poses[j-1], r=poses[j+1];
    assert.deepEqual(q,at(2+j/60));
    if(j>=12&&j<=70){
      const angle=axis+q.tiltDeg*Math.PI/180;
      assert.ok(Math.sin(angle)>.72);
      assert.ok(Math.cos(angle-Math.atan2(r.y-l.y,r.x-l.x))>.98);
    }
  }
  near(at(3.6).tiltDeg,-120);
  assert.throws(()=>cursorMove({...path,heading:'wrong'}));
  assert.throws(()=>cursorMove({...path,turnSec:0}));
  assert.throws(()=>cursorMove({...path,maxTiltDeg:20}));
  assert.throws(()=>cursorMove({...base,turnSec:.35}));
});
