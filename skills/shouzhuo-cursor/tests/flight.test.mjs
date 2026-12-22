import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cursorMove, cursorFigureEight, cursorSvg, CURSOR_HOTSPOTS, CURSOR_VIEWBOX,
} from '../assets/cursor/index.js';

const spec = JSON.parse(readFileSync(new URL('../assets/cursor/cursor-spec.json', import.meta.url)));
const flight = spec.motion.flight;
const viewport = { width:1440, height:1080 };
const from = { x:146, y:462 }, to = { x:1226, y:462 };
const wave = { viewport, from, to, size:140, path:'s', arc:0.17 };
const near = (a, b, eps = 1e-8) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('auto uses the logical viewport, including short entrances and exits', () => {
  const limit = flight.longDistanceToDiagonal * Math.hypot(viewport.width, viewport.height);
  const toX = x => ({x,y:from.y});
  for (const [a,b,mode,seconds] of [
    [toX(-110), from, 'flight', flight.durationSec.enter],
    [from, toX(-110), 'flight', flight.durationSec.exit],
    [to, toX(1440), 'flight', flight.durationSec.exit],
    [from, toX(from.x + limit), 'flight', flight.durationSec.move],
    [from, toX(from.x + limit - 1), 'classic', spec.motion.curves.approach.baseDurSec],
    [from, from, 'classic', spec.motion.curves.approach.baseDurSec],
  ]) {
    for (const k of [0.5, 1, 2]) {
      const scaled = p => ({x:p.x*k, y:p.y*k});
      const move = cursorMove({motion:'auto',from:scaled(a), to:scaled(b), viewport:{width:1440*k,height:1080*k}});
      assert.equal(move.motion, mode);
      near(move.sfx.duration_sec, seconds);
      near(move(0).size, viewport.height*k*spec.geometry.sizeRelativeToCompHeight.wideRatio);
      assert.deepEqual(move(seconds), {...scaled(b),size:move(0).size,tiltDeg:0,...(mode==='flight'?{scale:1}:{})});
    }
  }
});

test('经典指向与显式飞行可以单独调用', () => {
  const basic = cursorMove({from,to,curve:'strike'});
  const precise = cursorMove({viewport,from,to,curve:'strike',motion:'classic'});
  assert.equal(basic.motion,'classic');
  for (const t of [0,0.12,0.32,1]) {
    const {size,...pose} = precise(t);
    assert.deepEqual(pose,basic(t));
  }
  assert.equal(cursorMove({from,to:{x:170,y:450},size:90,motion:'flight'}).motion,'flight');
  assert.equal(cursorMove({...wave,to:{x:460,y:462}}).motion,'flight');
  assert.equal(cursorMove({...wave,to:from})(0.2).tiltDeg,0);
  assert.equal(cursorMove(wave).sfx.duration_sec,flight.durationSec.s);
});

test('one asymmetrical horizontal S carries speed through both bends and the crossing', () => {
  const at = cursorMove({...wave,duration:1});
  const mirror = cursorMove({...wave,arc:-wave.arc,duration:1});
  const start = at.centerAt(0);
  const cruise = [];
  let last = start, turns = 0, direction = -1, top = start.y, bottom = start.y;
  for (let i=1; i<=810; i++) {
    const t = i/1000, p = at.centerAt(t);
    assert.ok(p.x > last.x);
    near(p.y + mirror.centerAt(t).y,2 * start.y);
    if ((p.y-last.y)*direction < 0) { turns++; direction *= -1; }
    top = Math.min(top,p.y); bottom = Math.max(bottom,p.y);
    if (i>=380 && i<=670) cruise.push(gap(p,last));
    last = p;
  }
  assert.equal(turns,2);
  const amplitude = wave.arc * (to.x-from.x);
  near(start.y-top,1.075*amplitude,.02);
  near(bottom-start.y,.925*amplitude,.02);
  assert.ok(Math.max(...cruise)/Math.min(...cruise) < 1.06);
  assert.ok(at.centerAt(0.845).x > at.centerAt(1).x);
  assert.ok(at.centerAt(0.92).x < at.centerAt(1).x);
  assert.ok(Math.abs(at(0.92).tiltDeg) < 1e-8);
});

test('the nose tracks the tangent on S, diagonal and reverse arcs without an angle wrap', () => {
  const [hx,hy] = CURSOR_HOTSPOTS.arrow, [cx,cy] = flight.centroid;
  const restAngle = Math.atan2(hy-cy,hx-cx);
  for (const path of [
    wave, {from:{x:100,y:20},to:{x:750,y:900},arc:0.25},
    {from:to,to:{x:200,y:520}}, {from,to:{x:1200,y:880},arc:-0.19},
  ]) {
    const at = cursorMove({motion:'flight',viewport,...path,duration:1});
    for (let i=250;i<=685;i++) {
      const u=i/1000, a=at.centerAt(u-0.001), b=at.centerAt(u+0.001);
      const tangent=Math.atan2(b.y-a.y,b.x-a.x);
      const pose=at(u);
      const diff=restAngle+pose.tiltDeg*Math.PI/180-tangent;
      assert.ok(Math.cos(diff)>Math.cos(7*Math.PI/180));
      assert.ok(Math.abs(pose.tiltDeg-at(u-0.001).tiltDeg)<1);
      near(pose.scale,flight.minScale);
    }
  }
});

test('retiming, reverse seeking and hotspot compensation work on all three paths', () => {
  const [hx,hy] = CURSOR_HOTSPOTS.arrow, [cx,cy] = flight.centroid;
  for (const create of [
    opts=>cursorMove({...wave,...opts}),
    opts=>cursorMove({motion:'flight',from,to:{x:1180,y:730},viewport,...opts}),
    opts=>cursorFigureEight({origin:from,span:1080,...opts}),
  ]) {
    const at=create({start:1,duration:2,size:145});
    const slow=create({duration:4,size:145});
    const frames=Array.from({length:121},(_,i)=>at(1+i/60));
    for (let i=120;i>=0;i--) {
      const t=1+i/60,pose=at(t),c=at.centerAt(t);
      assert.deepEqual(pose,frames[i]);
      const other=slow(i/30);
      for (const key of Object.keys(pose)) near(pose[key],other[key]);
      const angle=pose.tiltDeg*Math.PI/180,k=pose.size*pose.scale/CURSOR_VIEWBOX;
      near(pose.x+k*((cx-hx)*Math.cos(angle)-(cy-hy)*Math.sin(angle)),c.x);
      near(pose.y+k*((cy-hy)*Math.cos(angle)+(cx-hx)*Math.sin(angle)),c.y);
      assert.ok(!cursorSvg(pose).transform.includes('NaN'));
    }
  }
});

test('flight resolves exact endpoints and keeps the whoosh attached to the sampled move', () => {
  const a={...from},b={...to};
  const at=cursorMove({...wave,from:a,to:b,start:2,duration:1.5});
  a.x=0; b.y=-100;
  for (const t of [0,2,3.5,10])
    assert.deepEqual(at(t),{...(t<=2?from:to),size:140,tiltDeg:0,scale:1});
  assert.equal(at.sfx.at_sec,2);
  assert.equal(at.sfx.duration_sec,1.5);
  assert.equal(at.sfx.velocity_curve.length,25);
  assert.equal(Math.max(...at.sfx.velocity_curve),1);
  for (const bad of [{viewport:null},{viewport:{width:1440,height:0}},{size:0},
    {motion:'fast'},{motion:'classic'},{path:'zigzag'},{viewport:undefined,size:undefined}])
    assert.throws(()=>cursorMove({...wave,...bad}));
  assert.throws(()=>at(Infinity));
  assert.throws(()=>at.centerAt(NaN));
});
