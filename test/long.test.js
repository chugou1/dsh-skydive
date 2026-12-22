import assert from 'node:assert/strict'
import test from 'node:test'
import { guardExecution } from '../bench/long/host.js'
import { dataFor, defaultLongTasks, judge, longTasks, request } from '../bench/long/tasks.js'
import { suites } from '../bench/online/cases.js'
import { report } from '../bench/online/report.js'

test('long tasks have independent goals, a shared boundary and a report suite', () => {
  assert.deepEqual(suites.long, defaultLongTasks)
  assert.ok(longTasks.includes('game2048long') && !defaultLongTasks.includes('game2048long'))
  const app = { name: 'Google Chrome', selector: '4242' }
  for (const task of longTasks) {
    const spec = dataFor(task, 0)
    const builtin = request(spec, app, 'builtin')
    const flow = request(spec, app, 'flow')
    assert.equal(builtin.replace('cua_run_code', '<tool>'), flow.replace('cua_flow', '<tool>'))
    assert.ok(flow.includes('cua_flow') && builtin.includes('cua_run_code'))
    assert.ok(flow.includes(spec.goal) && flow.includes('4242') && flow.includes('后台操作'))
  }
})

test('image search verification needs the exact query, a detail view and a loaded large image', () => {
  const spec = dataFor('images', 0)
  const state = {
    task: 'images', title: 'red fox - 搜索 图片',
    url: 'https://www.bing.com/images/search?view=detailV2&q=red+fox&mediaurl=https%3A%2F%2Fexample.test%2Ffox.jpg',
    bigImages: [{ width: 800, height: 600, src: 'https://example.test/fox.jpg', alt: 'red fox' }],
  }
  assert.equal(judge(spec, state).correct, true)
  assert.equal(judge(spec, { ...state, url: state.url.replace('red+fox', 'blue+whale') }).correct, false)
  assert.equal(judge(spec, { ...state, url: state.url.replace('view=detailV2&', '') }).correct, false)
  assert.equal(judge(spec, { ...state, bigImages: [] }).correct, false)
  assert.equal(judge(spec, { ...state, task: 'game2048' }).correct, false)
})

test('2048 verification uses the independently stored score on the game page only', () => {
  const spec = dataFor('game2048', 0)
  assert.equal(judge(spec, { task: 'game2048', url: 'https://2048game.com/', score: 100 }).correct, true)
  assert.equal(judge(spec, { task: 'game2048', url: 'https://2048game.com/', score: 99 }).correct, false)
  assert.equal(judge(spec, { task: 'game2048', url: 'https://2048game.com/', score: 0, best: 100 }).correct, true)
  assert.equal(judge(spec, { task: 'game2048', url: 'https://example.test/', score: 500 }).correct, false)
  const long = dataFor('game2048long', 0)
  assert.equal(long.target, 10000)
  assert.match(long.goal, /10000 分/)
  assert.equal(judge(long, { task: 'game2048long', url: 'https://2048game.com/', score: 10000 }).correct, true)
  assert.equal(judge(long, { task: 'game2048long', url: 'https://2048game.com/', score: 9999 }).correct, false)
  assert.equal(judge(long, { task: 'game2048long', url: 'https://example.test/', score: 20000 }).correct, false)
})

test('a focused long run reports only the tasks and groups recorded in its route', () => {
  const log = ['ROUTE ' + JSON.stringify({ suite: 'long', repetitions: 1, tasks: ['game2048long'], groups: ['flow'] })]
  log.push('TRIAL ' + JSON.stringify({ group: 'flow', task: 'game2048long', pair: 1, firstMs: 100, totalMs: 200,
    inputs: ['pressKey'], reads: 1, tools: ['cua_flow'], models: 1, plans: 0, ops: ['act'], errors: [],
    end: 'completed', claimed: true, verified: true, correct: true, attempts: 1, mistakes: 0, adherent: true, success: true }))
  const data = report(log.join('\n'))
  assert.deepEqual(Object.keys(data.byTask), ['game2048long'])
  assert.equal(data.all.flow.successes, 1)
  assert.equal(data.all.builtin.trials, 0)
  assert.equal(data.pairedSuccess.flow.trials, 0)
})

function guard(exec, { group = 'flow', ...overrides } = {}) {
  const agent = { id: 'long-agent' }
  const app = { name: 'Google Chrome', selector: '4242' }
  const state = { appHandle: 'app-1', snapshotId: 'snap-1', tree: '- [1] AXButton "New Game"' }
  const current = { agent, task: 'game2048', spec: dataFor('game2048', 0), row: { group, tools: [] }, state }
  return guardExecution({ agent, name: 'cua_flow', arguments: {}, ...exec }, { current, observer: undefined, app, ...overrides })
}

test('long guard permits target background tools and read-only discovery only', () => {
  assert.equal(guard({ name: 'cua_flow', arguments: { op: 'observe', app: '4242', mode: 'background', vision: true } }), undefined)
  assert.equal(guard({ name: 'cua_flow', arguments: { op: 'status' } }), undefined)
  assert.match(guard({ name: 'cua_flow', arguments: { op: 'observe', app: 'Google Chrome', mode: 'background' } }),
    /assigned app selector/)
  assert.match(guard({ name: 'cua_flow', arguments: { op: 'act', app: '4242', mode: 'drive' } }), /assigned app selector/)
  assert.equal(guard({ name: 'cua_run_code', arguments: { code: 'inspect(1)' } }), 'Only the assigned computer-use tool is available')
  assert.equal(guard({ name: 'cua_run_code', arguments: { code: 'inspect(1)' } }, { group: 'builtin' }), undefined)
  assert.match(guard({ name: 'cua_run_code', arguments: { code: 'await import("fs")' } }, { group: 'builtin' }), /Only the assigned/)
  assert.equal(guard({ name: 'cua', arguments: { method: 'listApps', params: {} } }), undefined)
  assert.equal(guard({ name: 'cua', arguments: { method: 'getCapabilities', params: {} } }), undefined)
  assert.equal(guard({ name: 'cua', arguments: { method: 'getApp', params: { selector: '4242' } } }), undefined)
  assert.match(guard({ name: 'cua', arguments: { method: 'getApp', params: { selector: 'other' } } }), /Read the assigned window/)
  assert.equal(guard({ name: 'cua', arguments: { method: 'getState', params: { appHandle: 'app-1' } } }), undefined)
  assert.equal(guard({ name: 'cua', arguments: { method: 'screenshot', params: { appHandle: 'app-1' } } }), undefined)
  assert.equal(guard({ name: 'cua', arguments: { method: 'pressKey', params: { appHandle: 'app-1', key: 'down', modifiers: [] } } }), undefined)
  assert.match(guard({ name: 'cua', arguments: { method: 'pressKey', params: { appHandle: 'wrong', key: 'down' } } }), /Read the assigned window/)
  assert.match(guard({ name: 'cua', arguments: { method: 'pressKey', params: { appHandle: 'app-1', useSystemInput: true } } }), /Background only/)
  assert.match(guard({ name: 'cua', arguments: { method: 'click', params: { appHandle: 'app-1', snapshotId: 'stale', elementId: '1' } } }), /approved controls/)
  assert.equal(guard({ name: 'cua', arguments: { method: 'click', params: { appHandle: 'app-1', snapshotId: 'snap-1', elementId: '1' } } }), undefined)
  assert.match(guard({ name: 'cua', arguments: { method: 'launchApp', params: { appHandle: 'app-1' } } }), /Unsupported desktop method/)
})
