import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boardClip, direction, prepareRecording, recordingStats } from '../bench/long/record.js'
import { guardExecution } from '../bench/long/host.js'
import { dataFor, judge } from '../bench/long/tasks.js'

function region(score = 0) {
  const cells = Array.from({ length: 16 }, (_, i) => {
    const x = 100 + i % 4 * 100, y = 200 + Math.floor(i / 4) * 100
    return [x, y, x + 95, y + 95]
  })
  return { x: 100, y: 200, width: 400, height: 400, cells, score, viewport: [900, 850] }
}

test('recording requires a complete, correctly laid out 4 by 4 board in view', () => {
  const good = region()
  assert.deepEqual(boardClip(good), { x: 100, y: 200, width: 400, height: 400, scale: 1 })
  const wrapped = region()
  wrapped.cells[3] = good.cells[4]
  for (const value of [null, wrapped, { ...good, score: null }, { ...good, viewport: [900, 550] },
    { ...good, cells: good.cells.slice(1) }, { ...good, x: -1 }]) assert.throws(() => boardClip(value))
})

test('the recorded score cannot come from a previous game', () => {
  const spec = { ...dataFor('game2048'), record: true }
  const state = { url: spec.start, task: spec.task, score: 96, best: 120 }
  assert.equal(judge(spec, state).correct, false)
  assert.equal(judge(spec, { ...state, score: 100 }).correct, true)
})

test('a recorded trial permits only background arrow keys on the assigned application', () => {
  const agent = {}, current = { agent, row: { group: 'builtin' }, state: { appHandle: 'x' }, spec: { record: true } }
  const guard = (method, params) => guardExecution({ agent, name: 'cua', arguments: { method, params } },
    { current, app: { selector: 'fixture' } })
  for (const key of ['left', 'ArrowUp', 'DOWN', 'right']) {
    assert.equal(guard('pressKey', { appHandle: 'x', key }), undefined)
  }
  for (const key of ['abc', 'left ', 'command']) assert.equal(direction({ key }), undefined)
  for (const extra of [{ appHandle: 'other' }, { modifiers: ['command'] }, { useSystemInput: true }]) {
    assert.ok(guard('pressKey', { appHandle: 'x', key: 'up', ...extra }))
  }
  assert.ok(guard('listApps', {}))
  assert.ok(guard('click', { appHandle: 'x' }))
})

test('the board timeline retains elapsed time on duplicate frames and never records arbitrary input', async t => {
  const root = mkdtempSync(join(tmpdir(), 'record-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  let score = 0
  const rec = await prepareRecording({
    evaluate: async () => region(score),
    send: async (method, args) => {
      assert.equal(method, 'Page.captureScreenshot')
      assert.deepEqual(args.clip, boardClip(region()))
      return { data: 'YWJj' }
    },
  }, join(root, 'flow-1'))
  score = 104
  rec.begin(performance.now())
  rec.press({ key: 'ArrowUp' })
  rec.press({ key: 'private' })
  const stats = await rec.finish({ group: 'flow', pair: 1, score, totalMs: 100, success: true }, 100)
  const log = JSON.parse(readFileSync(join(root, 'flow-1', 'timeline.json'), 'utf8'))
  assert.equal(stats.keys, 1)
  assert.equal(stats.firstAckMs, log.keys[0].ms)
  assert.equal(stats.previousSampleMs, 0)
  assert.deepEqual(log.keys.map(k => k.key), ['up'])
  assert.deepEqual(log.frames.map(f => f.file), [0, 0])
  assert.equal(log.hitMs, log.frames[1].ms)
})

test('uncut review keeps score changes, idle time and the response tail on one clock', async () => {
  const { concatList, validateTimeline } = await import('../bench/long/review.js')
  const data = { frames: [{ ms: 0, score: 0, file: 0 }, { ms: 450, score: 0, file: 0 },
    { ms: 541, score: 100, file: 2 }, { ms: 985, score: 120, file: 3 }],
    group: 'flow', pair: 1, totalMs: 951, hitMs: 541, keys: [{ ms: 500, key: 'down' }], target: 100, success: true }
  validateTimeline(data, 'flow', 1)
  assert.deepEqual(recordingStats(data), { hitMs: 541, previousSampleMs: 450, firstAckMs: 500,
    maxGapMs: 450, samples: 4, keys: 1 })
  const locked = { ...data, interruption: 'locked', success: false, frames: data.frames.slice(0, 2), keys: [], hitMs: null }
  validateTimeline(locked, 'flow', 1)
  assert.deepEqual(recordingStats(locked), { hitMs: null, previousSampleMs: null, firstAckMs: null,
    maxGapMs: 450, samples: 2, keys: 0 })
  assert.throws(() => validateTimeline({ ...data, interruption: 'locked' }, 'flow', 1))
  assert.equal(concatList(data), 'ffconcat version 1.0\nfile 0.jpg\nduration 0.541\nfile 2.jpg\nduration 0.41\nfile 2.jpg\n')
  for (const change of [{ hitMs: 950 }, { pair: 2 }, { keys: [{ ms: 500, key: 'input' }] },
    { frames: data.frames.with(3, { ...data.frames[3], file: 1 }) },
    { frames: [data.frames[0], { ms: 541, score: 100, file: '../private' }] }]) {
    assert.throws(() => validateTimeline({ ...data, ...change }, 'flow', 1))
  }
})

test('office reviews keep the assigned windows together and reject media outside the take', async t => {
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { review } = await import('../bench/office/review.js')
  const root = mkdtempSync(join(tmpdir(), 'office-review-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (group, file) => {
    const dir = join(root, 'audit-1-' + group)
    mkdirSync(dir, { recursive: true })
    const row = { task: 'audit', group, pair: 1, totalMs: 1000, firstMs: 200,
      interaction: { inputMs: [200] }, inputs: ['invoke'], success: true, completed: 4, required: 4,
      windows: { source: [{ ms: 0, file }], destination: [{ ms: 0, file: 0 }] } }
    writeFileSync(join(dir, 'timeline.json'), JSON.stringify(row))
  }
  write('builtin', 0)
  assert.throws(() => review(root, 'audit'))
  write('flow', 2)
  const html = readFileSync(review(root, 'audit'), 'utf8')
  assert.ok(html.includes('audit-1-flow/source/2.jpg'))
  assert.ok(html.includes('audit-1-builtin/destination/0.jpg'))
  for (const file of ['../../elsewhere', -1, 2.1]) {
    write('flow', file)
    assert.throws(() => review(root, 'audit'))
  }
  assert.throws(() => review(root, '../audit'))
})
