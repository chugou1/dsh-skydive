import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  cursorMove, cursorFigureEight, dragSwing, evaluateLaggedTagAnchor, evalClickScale, cursorSvg, drawCursor,
  CURSOR_THEMES, CURSOR_HOTSPOTS, CURSOR_VIEWBOX, CURSOR_PATHS, CURSOR_CURVES,
} from '../assets/cursor/index.js';

const read = file => readFileSync(new URL('../assets/cursor/' + file, import.meta.url), 'utf8');
const spec = JSON.parse(read('cursor-spec.json'));
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-8, `${a} ≠ ${b}`);
const from = {x:10,y:95}, to = {x:810,y:95};

test('SVG outlines, hotspots, palette and sizes match the design files', () => {
  assert.deepEqual(CURSOR_HOTSPOTS, spec.geometry.hotspots);
  assert.equal(CURSOR_VIEWBOX, spec.geometry.viewBox);
  assert.deepEqual(CURSOR_THEMES, spec.themes);
  assert.equal(CURSOR_THEMES.shouzhuo.label, 'Cursor');
  for (const [name,file] of Object.entries(spec.geometry.svgFiles)) {
    const paths = [...read(file).matchAll(/ d="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(paths, Object.values(CURSOR_PATHS[name === 'grab' ? 'grab' : 'arrow']));
  }
  for (const macro of [true,false]) {
    const { transform } = cursorSvg({...from, height:1080, macro});
    const ratios = spec.geometry.sizeRelativeToCompHeight;
    const scale = 1080 * (macro ? ratios.macroEffectiveRatio : ratios.wideRatio) / 512;
    assert.equal(transform, `translate(10 95) rotate(0) scale(${scale}) translate(-122 -70)`);
  }
});

test('movement is seekable, starts and stops exactly, and exports sound timing', () => {
  for (const curve of Object.keys(CURSOR_CURVES)) {
    const at = cursorMove({curve,from,to,start:1});
    const duration = spec.motion.curves[curve].baseDurSec;
    assert.deepEqual(at(0),{...from,tiltDeg:0});
    const t = 1 + duration/2;
    const pose = at(t);
    assert.ok(pose.x > from.x && pose.x < to.x && pose.y > from.y);
    assert.ok(pose.tiltDeg > 0 && pose.tiltDeg <= spec.motion.adaptiveTilt.tiers[curve].defaultMaxDeg);
    assert.deepEqual(at(1 + duration),{...to,tiltDeg:0});
    assert.deepEqual(at(t),pose);
    assert.deepEqual(at(t),cursorMove({curve,from,to,start:1,arc:spec.motion.arcPath.defaultArcBias})(t));
    assert.equal(at.sfx.duration_sec,duration);
    assert.equal(at.sfx.velocity_curve.length,25);
    assert.equal(Math.max(...at.sfx.velocity_curve),1);
  }
  assert.ok(cursorMove({from:to,to:from})(0.1).tiltDeg < 0);
  assert.ok(cursorMove({from,to,arc:-0.16})(0.1).y < from.y);
  assert.equal(cursorMove({from,to:from})(0.1).tiltDeg,0);
});

test('双环轨迹等宽交叉，转向后回到同一热点', () => {
  const {baseDurSec, sizeToSpan, minScale} = spec.motion.figureEight;
  const span = 800;
  const at = cursorFigureEight({origin:to,span});
  const rest = {...to,size:span*sizeToSpan,tiltDeg:0,scale:1};
  for (const t of [-1,0,baseDurSec,baseDurSec+1]) assert.deepEqual(at(t),rest);
  const start = at.centerAt(0), mid = at.centerAt(baseDurSec/2);
  near(start.x,mid.x); near(start.y,mid.y);
  const xs = [], ys = [];
  for (let i=0; i<=400; i++) {
    const t = i*baseDurSec/400;
    const p = at.centerAt(t), mirror = at.centerAt(baseDurSec-t);
    xs.push(p.x); ys.push(p.y);
    near(p.x+mirror.x,2*start.x);
    near(p.y+mirror.y,2*start.y);
    assert.ok(at(t).scale>=minScale && at(t).scale<=1);
  }
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - span) < .1);
  assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - .4*span) < .1);
  assert.ok(at(baseDurSec/2).tiltDeg < at(baseDurSec/4).tiltDeg);
  assert.ok(at(baseDurSec/2).tiltDeg < at(baseDurSec*3/4).tiltDeg);
});

test('figure eight scales, retimes and samples backwards without wrapping the angle', () => {
  const origin = {...from};
  const at = cursorFigureEight({origin,span:1000,size:90});
  const slow = cursorFigureEight({origin,span:500,size:45,start:1,duration:2*spec.motion.figureEight.baseDurSec});
  origin.x = 0;
  const frames = Array.from({length:1+120*spec.motion.figureEight.baseDurSec},(_,i)=>at(i/120));
  for (let i=frames.length-1;i>=0;i--) {
    const pose = frames[i];
    assert.deepEqual(at(i/120),pose);
    const half = slow(1+i/60);
    near(half.x-from.x,(pose.x-from.x)/2);
    near(half.y-from.y,(pose.y-from.y)/2);
    near(half.tiltDeg,pose.tiltDeg);
    near(half.scale,pose.scale);
    if (i) assert.ok(Math.abs(pose.tiltDeg-frames[i-1].tiltDeg)<14);
    assert.ok(pose.scale >= 0.8 && pose.scale <= 1);
    assert.equal(pose.size,90);
    assert.ok(cursorSvg(pose).transform.startsWith('translate('));
  }
  assert.throws(()=>at(NaN));
  for (const bad of [{origin:null},{span:0},{size:-1},{duration:0},{start:Infinity}])
    assert.throws(()=>cursorFigureEight({origin:from,span:500,...bad}),RangeError);
});

test('press rebounds with no overshoot and SVG scales about the grab hotspot', () => {
  const tSec = (0.5 ** (1/0.75)) * 4/30;
  near(evalClickScale(tSec),spec.motion.curves.click.minScale);
  assert.equal(evalClickScale(-1),1);
  assert.equal(evalClickScale(4/30),1);
  const result = cursorSvg({...from, kind:'grab', tiltDeg:24, size:512, clickSec:0, tSec});
  assert.equal(result.transform,`translate(10 95) rotate(24) scale(${evalClickScale(tSec)}) translate(-256 -300)`);
  assert.equal(result.outer.fill,'#ffffff');
  assert.equal(result.inner.fill,'#2f81f7');
});

test('Canvas uses the SVG paths and restores both transforms and opacity', () => {
  const old = globalThis.Path2D;
  globalThis.Path2D = class { constructor(d){ this.d = d; } };
  const stack = [], calls = [];
  const ctx = {
    canvas:{height:720}, globalAlpha:0.4,
    save(){ stack.push(this.globalAlpha); }, restore(){ this.globalAlpha=stack.pop(); },
    translate(...args){ calls.push(args); }, rotate(){}, scale(){},
    fill(path){ calls.push([path.d,this.fillStyle,this.globalAlpha]); },
  };
  try {
    drawCursor(ctx,{...from, kind:'grab', theme:'claude'});
    assert.deepEqual(calls,[[10,95],[-256,-300],
      [CURSOR_PATHS.grab.outer,'#ffffff',1], [CURSOR_PATHS.grab.inner,CURSOR_THEMES.claude.accentColor,1]]);
    assert.equal(stack.length,0);
    assert.equal(ctx.globalAlpha,0.4);
  } finally {
    if (old === undefined) delete globalThis.Path2D;
    else globalThis.Path2D = old;
  }
});

test('the rotating body stays pinned to the hand, including during reverse seeks', () => {
  const pin = {x:-50,y:-90};
  const drag = dragSwing({from,to,pin,at:0.2,duration:1.3});
  assert.ok(drag.sample(drag.end).released);
  for(let i=90;i>=0;i--){
    const {x,y,body} = drag.sample(i/60);
    const c = Math.cos(body.angle), s = Math.sin(body.angle);
    near(body.x + c*pin.x - s*pin.y,x);
    near(body.y + s*pin.x + c*pin.y,y);
  }
});

test('the name tag trails the pointer, stays level, and settles', () => {
  const at = cursorMove({from,to,start:0.2,curve:'strike'});
  const tag = t => evaluateLaggedTagAnchor(at,t);
  const moving = tag(0.45);
  assert.ok(moving.x < at(0.45).x && moving.x > from.x);
  assert.equal(moving.rotationDeg,0);
  assert.deepEqual(tag(2),{...to,rotationDeg:0});
  assert.deepEqual(tag(0.45),moving);
});

test('invalid input is rejected before drawing', () => {
  assert.throws(()=>cursorMove({from,to,duration:0}));
  assert.throws(()=>cursorMove({from,to,curve:'pause'}));
  assert.throws(()=>cursorSvg({...from,size:80,clickSec:1}));
  assert.throws(()=>cursorSvg({...from,height:0}));
});

test('a standalone copy runs from a new project and preserves existing edits', async () => {
  const root = mkdtempSync(join(tmpdir(),'shouzhuo-cursor-'));
  const script = fileURLToPath(new URL('../scripts/add-cursor.mjs',import.meta.url));
  const add = dir => spawnSync(process.execPath,[script,dir],{cwd:root,encoding:'utf8'});
  try {
    const dir = join(root,'动画 src','cursor');
    assert.equal(add(dir).status,0);
    assert.equal(add(dir).status,0);
    const copy = await import(pathToFileURL(join(dir,'index.js')));
    assert.deepEqual(copy.cursorMove({from,to})(0.1),cursorMove({from,to})(0.1));
    const wave = {from,to,viewport:{width:960,height:720},path:'s'};
    assert.equal(copy.cursorMove(wave).motion,'flight');
    assert.deepEqual(copy.cursorMove(wave)(0.85),cursorMove(wave)(0.85));
    const loop = {origin:from,span:800};
    assert.deepEqual(copy.cursorFigureEight(loop)(1.45),cursorFigureEight(loop)(1.45));
    assert.ok(existsSync(join(dir,spec.geometry.svgFiles.grab)));
    const conflict = join(root,'conflict');
    const entry = join(conflict,'pointer.js');
    mkdirSync(conflict);
    writeFileSync(entry,'// local edit');
    assert.equal(add(conflict).status,1);
    assert.equal(readFileSync(entry,'utf8'),'// local edit');
    assert.ok(!existsSync(join(conflict,'index.js')));
  } finally { rmSync(root,{recursive:true,force:true}); }
});
