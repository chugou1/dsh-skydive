import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { measure } from '../bench/online/measure.js'
import { score, summarize, report } from '../bench/online/report.js'
import { prompt, trial } from '../bench/online/cases.js'

test('receipts and claims cannot override the fixture, extra submissions or cross-tool calls', () => {
  const row = { group: 'flow', tools: ['cua_flow'], end: 'completed', claimed: true, verified: true }
  const state = { correct: true, attempts: 1, mistakes: 0 }
  assert.equal(score(row, state).success, true)
  for (const change of [{ correct: false }, { attempts: 2 }, { mistakes: 1 }]) {
    assert.equal(score(row, { ...state, ...change }).success, false)
  }
  assert.equal(score({ ...row, tools: ['cua_run_code'] }, state).success, false)
  const spec = trial('route', 1)
  for (const group of ['flow', 'builtin']) assert.ok(!prompt(spec, 'test', group).includes(spec.reference))
})

test('missing first input is excluded from latency, retained in success denominator', () => {
  const rows = [null, 100, 180].map(firstMs => ({ group: 'flow', firstMs, totalMs: 200, models: 3,
    tools: ['cua_flow'], claimed: true, success: !!firstMs, correct: !!firstMs }))
  const stats = summarize(rows).flow
  assert.deepEqual(stats.firstMs, { n: 2, median: 140, p90: 180 })
  assert.equal(stats.trials, 3)
  assert.equal(stats.successes, 2)
  assert.equal(stats.falseDone, 1)
  assert.throws(() => report('ROUTE {"repetitions":1}'), /Incomplete/)
})

test('both arms see the same request, without the current review code or the protected toggle state', () => {
  for (const task of ['form', 'prefs', 'keep', 'review']) {
    const spec = trial(task, 1, 'mixed')
    for (const group of ['builtin', 'flow']) {
      const message = prompt(spec, 'test', group)
      assert.ok(message.includes(spec.goal))
      assert.ok(message.includes(spec.until))
      assert.ok(!message.includes(spec.reference))
      assert.ok(!message.includes('alternate'))
    }
  }
})

test('the release suite retains all pairs, including incomplete attempts', () => {
  const lines = ['ROUTE {"suite":"release","repetitions":1}']
  for (const task of ['form', 'prefs', 'lookup', 'route', 'keep', 'review']) {
    for (const group of ['builtin', 'flow']) {
      lines.push('TRIAL ' + JSON.stringify({ group, task, pair: 1, tools: [], success: task !== 'keep' || group === 'flow' }))
    }
  }
  const data = report(lines.join('\n'))
  assert.equal(data.all.flow.trials, 6)
  assert.equal(data.all.builtin.successes, 5)
  assert.equal(data.pairedSuccess.flow.trials, 5)
})

test('measure records actual cua_flow ops from call arguments and counts planner requests', () => {
  const handlers = {}, cancelled = []
  const session = { id: 'session-1' }
  const agent = { id: 'agent-1', session, cancel: reason => cancelled.push(reason) }
  const row = { tools: [], models: 0, plans: 0, inputs: [], reads: 0, errors: [], end: 'missing', claimed: false, verified: false }
  measure({ on: (event, fn) => { handlers[event] = fn } }, () => ({ agent, row, start: 0 }),
    new Set(['invoke']), { models: 8, tools: 8 })
  const call = (name, args) => handlers['session/event'](session, { type: 'tool/call', data: { name, arguments: args } })
  call('cua_flow', JSON.stringify({ op: 'observe', app: 'demo' }))
  call('cua_flow', JSON.stringify({ op: 'apply', app: 'demo' }))
  call('cua_run_code', JSON.stringify({ code: 'await tools.cua({})' }))
  call('cua_flow', JSON.stringify({ app: 'demo' }))
  call('cua_flow', '{bad json')
  assert.deepEqual(row.ops, ['observe', 'apply', 'invalid', 'invalid'])
  assert.deepEqual(row.tools, ['cua_flow', 'cua_flow', 'cua_run_code', 'cua_flow', 'cua_flow'])
  const stream = system => handlers['llm/stream']({ sessionId: 'session-1', system }, () => {})
  stream('Operate only the selected window for the supplied goal.')
  stream('You are a general assistant.')
  assert.equal(row.models, 2)
  assert.equal(row.plans, 1)
  assert.deepEqual(cancelled, [])
  call('cua_flow', { op: 'task', mode: 'background', goal: 'private' })
  call('cua_flow', { op: 'act', mode: 'preview', plan: 'type private' })
  call('cua_flow', { op: 'apply', mode: 'bad private value' })
  assert.deepEqual(row.actionModes, ['omitted', 'background', 'preview', 'invalid'])
  assert.deepEqual(summarize([{ ...row, group: 'flow' }]).flow.actionModes,
    { omitted: 1, background: 1, preview: 1, invalid: 1 })
  assert.ok(!JSON.stringify(row).includes('private'))
})

test('the plans counter still matches the planner system prompt used by cua_flow', () => {
  const source = readFileSync(new URL('../src/dsh.js', import.meta.url), 'utf8')
  const system = source.match(/const system = `([\s\S]*?)`\s*\n/)?.[1] ?? ''
  assert.ok(system.startsWith('Operate only'), 'planner prompt prefix changed; update the plans counter in bench/online/measure.js')
})

test('ops stay per trial and are summarized only when a run recorded them', () => {
  const log = ['ROUTE ' + JSON.stringify({ suite: 'apps', repetitions: 1 })]
  for (const task of ['writer', 'settings', 'bookmarks']) {
    for (const group of ['builtin', 'flow']) {
      const ops = group === 'flow' ? (task === 'writer' ? ['observe', 'apply'] : ['apply']) : []
      log.push('TRIAL ' + JSON.stringify({ group, task, pair: 1, firstMs: 100, totalMs: 200, inputs: ['invoke'], reads: 0,
        tools: group === 'flow' ? ['cua_flow', 'cua_flow'] : ['cua_run_code'], ops, models: 2,
        plans: group === 'flow' && task === 'writer' ? 1 : 0, errors: [], end: 'completed', claimed: true,
        verified: true, correct: true, attempts: 1, mistakes: 0, adherent: true, success: true }))
    }
  }
  const data = report(log.join('\n'))
  assert.deepEqual(data.rows.find(r => r.group === 'flow' && r.task === 'writer').ops, ['observe', 'apply'])
  assert.deepEqual(data.all.flow.ops, { observe: 1, apply: 3 })
  assert.deepEqual(data.all.builtin.ops, {})
  assert.deepEqual(data.byTask.writer.flow.ops, { observe: 1, apply: 1 })
  assert.deepEqual(data.pairedSuccess.flow.ops, { observe: 1, apply: 3 })
  assert.deepEqual(data.all.flow.plans, { n: 3, median: 0, p90: 1 })
  assert.equal(data.all.builtin.plans.n, 3)

  const legacy = summarize([{ group: 'flow', tools: ['cua_flow'], models: 1, plans: 0, firstMs: 10, totalMs: 20,
    success: false, correct: false, claimed: false, mistakes: 0 }]).flow
  assert.ok(!('ops' in legacy))
  assert.ok(!('plans' in legacy))
})

test('office reports record workflow types, count pointer events and distinguish a locked desktop', () => {
  const handlers = {}, session = {}
  const row = { group: 'flow', tools: [], ops: [], errors: [], end: 'completed', pointerEvents: 8 }
  measure({ on: (event, fn) => { handlers[event] = fn } }, () => ({ agent: { session }, row }), new Set())
  for (const args of [{ op: 'observe', table: { where: [['A', 'private']] } },
    { op: 'apply', items: [{ menu: 'private' }], read: ['Field'] }, { op: 'apply', items: [] }]) {
    handlers['session/event'](session, { type: 'tool/call', data: { name: 'cua_flow', arguments: args } })
  }
  const state = { correct: true, attempts: 1, mistakes: 0 }
  assert.equal(score(row, state).success, true)
  const message = { isError: true, content: [{ type: 'text', text: 'Error: An unlocked desktop is required' }] }
  handlers['session/event'](session, { type: 'tool/result', data: { message } })
  assert.equal(row.interruption, 'locked')
  assert.equal(score(row, state).success, false)
  const stats = summarize([row]).flow
  assert.deepEqual(stats.workflows, { table: 1, inspectItems: 1, editItems: 1 })
  assert.equal(stats.pointerEvents, 8)
  assert.equal(stats.interruptions, 1)
  assert.ok(!JSON.stringify(row).includes('private'))
})
