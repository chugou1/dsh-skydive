import test from 'node:test';
import assert from 'node:assert/strict';
import { cursorMove, cursorSvg, CURSOR_CURVES, sampleCurveVelocity } from '../assets/cursor/index.js';

const viewport = { width:1440, height:1080 };
const from = { x:100, y:240 }, to = { x:1100, y:240 };
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-8, `${a} ≠ ${b}`);

test('短移、跨屏指向和画外入场都默认使用经典动作', () => {
  for (const [a,b,curve,duration] of [
    [from,{x:112,y:240},'strike',.56],
    [from,to,'strike',.56],
    [to,from,'strike',.56],
    [{x:1550,y:460},from,'approach',.48],
    [{x:-1,y:240},to,'approach',.48],
  ]) {
    const move = cursorMove({viewport,from:a,to:b});
    const ref = cursorMove({from:a,to:b,curve});
    assert.equal(move.motion,'classic');
    assert.equal(move.sfx.duration_sec,duration);
    assert.deepEqual(move.sfx.velocity_curve,sampleCurveVelocity(CURSOR_CURVES[curve]));
    for (let i=60;i>=0;i--) {
      const t = duration*i/60;
      const {size,...pose} = move(t);
      near(size,viewport.height*.0921);
      assert.deepEqual(pose,ref(t));
    }
    assert.deepEqual(move(2),{...b,size:viewport.height*.0921,tiltDeg:0});
  }
  assert.equal(cursorMove({from,to}).sfx.duration_sec,.48);
});

test('三条缓动曲线在用时 34% 处的位置与倾角', () => {
  for (const [curve,duration,x,y,tilt] of [
    ['approach',.48,968.103592213724,276.63991852779276,2.6075376238703063],
    ['strike',.56,502.11197711287923,316.93373919208017,47.68891544235236],
    ['exit',.36,203.64452466097185,269.72874789400737,.685596696127884],
  ]) {
    const move = cursorMove({from,to,viewport,curve});
    assert.equal(move.sfx.duration_sec,duration);
    const p = move(.34*duration);
    near(p.x,x); near(p.y,y); near(p.tiltDeg,tilt);
  }
});

test('精细指向可以收小倾角，保留已有点击位置和时刻', () => {
  const options = {from,to:{x:140,y:240},viewport,start:.8,duration:.33,arc:0};
  const normal = cursorMove(options);
  const small = cursorMove({...options,maxTiltDeg:12});
  assert.equal(small.motion,'classic');
  assert.deepEqual(small.sfx,normal.sfx);
  for (let i=0;i<=60;i++) {
    const t = .8 + i/120;
    const p = small(t);
    near(p.x,normal(t).x); near(p.y,240);
    assert.ok(Math.abs(p.tiltDeg)<=12);
  }
  near(small(1.13).x,140);
  near(small(1.13).tiltDeg,0);
});

test('自定义表演可独立指定位置、朝向、尺寸，途经点和飞行工具按需启用', () => {
  const pose = cursorSvg({x:320,y:240,tiltDeg:-45,size:128,scale:.8});
  assert.equal(pose.transform,'translate(320 240) rotate(-45) scale(0.2) translate(-122 -70)');
  const opts = {from,to,viewport};
  const via = {x:840,y:560,at:.36};
  const move = cursorMove({...opts,via:[via]});
  assert.equal(move.motion,'route');
  near(move(.36).x,via.x); near(move(.36).y,via.y);
  assert.equal(cursorMove({...opts,heading:'travel'}).motion,'route');
  assert.equal(cursorMove({...opts,motion:'flight'}).motion,'flight');
  assert.equal(cursorMove(opts).motion,'classic');
});
