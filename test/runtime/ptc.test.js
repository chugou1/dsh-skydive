import test from 'node:test'
import assert from 'node:assert/strict'
import { connectFlow } from '../../src/runtime/ptc.js'
import { fixture, finish, output } from '../helpers/fixture.js'

test('PTC resolves current bindings and retains only its own application selection', async () => {
  const d = fixture()
  const signal = new AbortController().signal
  let generation = 0
  const calls = []
  const flow = connectFlow(() => ({
    cua({ method, params }) {
      calls.push(generation)
      return d.call(method, params, signal)
    },
  }))
  const first = await flow({ op: 'observe', app: 'Fixture' })
  generation++
  const r = await flow({ op: 'act', app: 'Fixture', windowId: first.windowId, frame: first.frame,
    plan: 'find Increment', mode: 'background', until: 'Count 1', reuseMs: 500 })
  assert.equal(r.status, 'matched')
  assert.equal(r.metrics.reused, 1)
  assert.equal(d.calls.filter(c => c.method === 'getApp').length, 1)
  assert.equal(calls.at(-1), 1)
  await assert.rejects(flow({ op: 'act', app: 'Fixture', plan: 'invoke 2', mode: 'background' }), /denied/)
})

test('PTC custom stream respects participant confirmation', async () => {
  const d = fixture()
  const flow = connectFlow(() => ({
    cua: ({ method, params }) => d.call(method, params, new AbortController().signal),
    ask_user_question: async ({ questions: [q] }) => ({ answers: [{ id: q.id, selected: ['Allow once'] }] }),
  }), async function* () { yield output('find Increment\n'); yield finish })
  const r = await flow({ op: 'task', app: 'Fixture', goal: 'increment', mode: 'background', until: 'Count 1' })
  assert.equal(r.status, 'matched')
  assert.equal((await flow({ op: 'history' })).runs.length, 1)
})

test('frame stream locks the selected window, suppresses repeats and stops pulling on break', async () => {
  const d = fixture()
  const flow = connectFlow(() => ({
    cua: ({ method, params }) => d.call(method, params, new AbortController().signal),
  }))
  const frames = []
  for await (const view of flow.frames({ app: 'Fixture' }, { durationMs: 500 })) {
    frames.push(view)
    if (frames.length === 2) break
    d.windows.push({ windowId: 'other', isOnScreen: true })
    d.tree += '\nNew status'
  }
  assert.equal(frames.length, 2)
  assert.equal(frames[1].changed, true)
  assert.match(frames[1].tree, /New status/)
  assert.equal(d.calls.filter(c => c.method === 'getState').length, 2)
  const target = { app: 'Fixture', windowId: 'main' }
  assert.equal((await Array.fromAsync(flow.frames(target, { durationMs: 20 }))).length, 1)
  await assert.rejects(flow.frames({ ...target, plan: 'invoke 1' }).next(), /read-only/)
  await assert.rejects(flow.frames(target, { maxFrames: 120 }).next(), /limits/)
})

test('PTC applies the same turn repeat guard to buttons and saves', async () => {
  const d = fixture()
  const flow = connectFlow(() => ({
    cua: ({ method, params }) => d.call(method, params, new AbortController().signal),
  }))
  const click = { op: 'act', app: 'Fixture', mode: 'background', plan: 'find Increment' }
  const first = await flow(click)
  assert.equal(first.status, 'dispatched')
  const replay = await flow({ ...click, windowId: 'main', plan: 'invoke 1' })
  assert.equal(replay.status, 'repeat-blocked')
  assert.equal(replay.metrics.dispatched, 0)
  assert.equal(d.calls.filter(c => c.method === 'invoke').length, 1)
  assert.equal((await flow({ ...click, windowId: 'main', frame: replay.frame, plan: 'invoke 1' })).status, 'dispatched')

  const text = fixture()
  text.tree = '- [1] AXTextArea valueWritable=true = "Alpha" selection=unavailable\n' +
    '- [2] AXTextArea valueWritable=true = "Beta" selection=unavailable'
  const save = connectFlow(() => ({
    cua: ({ method, params }) => text.call(method, params, new AbortController().signal),
    ask_user_question: async ({ questions: [q] }) => ({ answers: [{ id: q.id, selected: ['Allow once'] }] }),
  }))
  const command = { op: 'act', app: 'Fixture', mode: 'background', windowId: 'main', plan: 'key cmd+s' }
  assert.equal((await save(command)).saveReadback, 'unchanged-after-shortcut')
  const blocked = await save(command)
  assert.equal(blocked.saveReadback, 'repeat-blocked')
  assert.equal(blocked.status, 'repeat-blocked')
  assert.equal(blocked.metrics.dispatched, 0)
  assert.equal(text.calls.filter(c => c.method === 'pressKey').length, 1)
})

test('PTC indexes an observed table and rejects a mismatched apply before dispatch', async () => {
  const d = fixture()
  d.tree = ['Old Name | New Name', 'Alpha | Beta', 'Gamma | Delta']
    .map((line, i) => '- [' + (i + 1) + '] AXTextArea valueWritable=true = "' + line + '" selection=unavailable')
    .join('\n')
  const flow = connectFlow(() => ({
    cua: ({ method, params }) => d.call(method, params, new AbortController().signal),
  }))
  const observed = await flow({ op: 'observe', app: 'Fixture' })
  assert.deepEqual(observed.columns, ['Old Name', 'New Name'])
  const before = d.calls.length
  await assert.rejects(flow({ op: 'apply', app: 'Fixture', mode: 'background', path: ['Rename'], submit: 'Save',
    items: [{ menu: 'Gamma', fields: [['New Name', 'Beta']], until: 'Beta' }] }), /Row mismatch in item 1/)
  assert.equal(d.calls.length, before)
})

test('PTC records failed and externally cancelled operations once in terminal history', async () => {
  const d = fixture()
  const base = d.call
  let failRead = true
  const flow = connectFlow(() => ({
    cua: ({ method, params }) => {
      if (method === 'getState' && failRead) {
        failRead = false
        return Promise.reject(new Error('fixture read exploded'))
      }
      return base(method, params, new AbortController().signal)
    },
  }))
  await assert.rejects(flow({ op: 'observe', app: 'Fixture' }), /fixture read exploded/)
  let runs = (await flow({ op: 'history' })).runs
  assert.equal(runs.length, 1)
  assert.equal(runs[0].op, 'observe')
  assert.equal(runs[0].status, 'failed')
  assert.match(runs[0].error, /fixture read exploded/)
  assert.equal(runs[0].dispatched, 0)

  const controller = new AbortController()
  const pending = flow({ op: 'act', app: 'Fixture', windowId: 'main', mode: 'background',
    plan: 'wait 1000' }, controller.signal)
  setTimeout(() => controller.abort(), 30)
  await assert.rejects(pending, error => error?.name === 'AbortError')
  runs = (await flow({ op: 'history' })).runs
  assert.deepEqual(runs.map(run => run.status), ['failed', 'cancelled'])
  assert.equal(runs[1].op, 'act')
  assert.match(runs[1].error, /abort/i)

  const observed = await flow({ op: 'observe', app: 'Fixture' })
  assert.equal(observed.windowId, 'main')
  runs = (await flow({ op: 'history' })).runs
  assert.deepEqual(runs.map(run => run.status), ['failed', 'cancelled', 'succeeded'])
  assert.equal(runs[2].resultStatus, 'observed')
})

test('stop releases a PTC approval wait and a late Allow cannot dispatch', async () => {
  const d = fixture()
  let resolveQuestion
  let asked
  const questionShown = new Promise(resolve => { asked = resolve })
  const flow = connectFlow(() => ({
    cua: ({ method, params }) => d.call(method, params, new AbortController().signal),
    ask_user_question: async ({ questions: [q] }) => {
      asked()
      return new Promise(resolve => { resolveQuestion = () => resolve({ answers: [{ id: q.id, selected: ['Allow once'] }] }) })
    },
  }))
  const pending = flow({ op: 'act', app: 'Fixture', mode: 'background', plan: 'key enter' })
  await questionShown
  assert.deepEqual(await flow({ op: 'stop' }), { stopping: true })
  await assert.rejects(pending, /stopped|cancel/i)
  assert.deepEqual((await flow({ op: 'history' })).runs.map(run => run.status), ['cancelled'])
  assert.equal((await flow({ op: 'observe', app: 'Fixture' })).status, 'observed')
  resolveQuestion()
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(!d.calls.some(call => ['typeText', 'pressKey', 'paste', 'setValue'].includes(call.method)))
})

test('PTC preserves possible-input guidance when the transport loses an acknowledgement', async () => {
  const d = fixture()
  d.tree = '- [1] AXTextField valueWritable=true "Name" = "Old"\n- [2] AXButton "Save"'
  const flow = connectFlow(() => ({ cua: async ({ method, params }) => {
    const result = await d.call(method, params, new AbortController().signal)
    if (method === 'setValue') throw new Error('bridge lost the response')
    return result
  } }))
  await assert.rejects(flow({ op: 'act', app: 'Fixture', mode: 'background', plan: 'fill Name = Gold' }), error => {
    assert.match(error.message, /unacknowledged attempt may still have been delivered/)
    assert.equal(error.attempted, 1)
    assert.equal(error.dispatched, 0)
    return true
  })
  assert.equal(d.calls.filter(call => call.method === 'setValue').length, 1)
})

test('stop releases a pending host read, admits the next flow, and ignores its late reply', async () => {
  const d = fixture()
  let entered, release
  const started = new Promise(resolve => { entered = resolve })
  const gate = new Promise(resolve => { release = resolve })
  let pending = true
  let hostCalls = 0
  const flow = connectFlow(() => ({ cua: async ({ method, params }) => {
    hostCalls++
    if (method === 'getState' && pending) {
      pending = false
      entered()
      await gate
      return { dispatched: true }
    }
    return d.call(method, params, new AbortController().signal)
  } }))
  const first = flow({ op: 'observe', app: 'Fixture', windowId: 'main' })
  const rejected = assert.rejects(first, error => error.code === 'MISSION_TERMINAL')
  await started
  assert.equal((await flow.stop()).stopping, true)
  // No mock promise has been released: the next operation must already enter.
  assert.equal((await flow({ op: 'observe', app: 'Fixture' })).status, 'observed')
  await rejected
  const calls = hostCalls
  const fixtureCalls = d.calls.length
  release()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(hostCalls, calls)
  assert.equal(d.calls.length, fixtureCalls)
  assert.deepEqual((await flow({ op: 'history' })).runs.map(run => run.status), ['cancelled', 'succeeded'])
})

test('stop during a pending host write retains it as uncertain and never replays it', async () => {
  const d = fixture()
  let entered, release
  const started = new Promise(resolve => { entered = resolve })
  const gate = new Promise(resolve => { release = resolve })
  let pending = true
  let hostCalls = 0
  const flow = connectFlow(() => ({
    cua: async ({ method, params }) => {
      hostCalls++
      if (method === 'invoke' && pending) {
        pending = false
        entered()
        await gate
        return { dispatched: true }
      }
      return d.call(method, params, new AbortController().signal)
    },
    ask_user_question: async ({ questions: [q] }) => ({ answers: [{ id: q.id, selected: ['Allow once'] }] }),
  }))
  const first = flow({ op: 'act', app: 'Fixture', mode: 'background', plan: 'invoke 1' })
  const rejected = assert.rejects(first, error => error.code === 'MISSION_TERMINAL')
  await started
  const stopped = await flow.stop()
  assert.equal(stopped.stopping, true)
  assert.deepEqual(stopped.mission.ledger.uncertain.map(entry => [entry.method, entry.status]),
    [['invoke', 'uncertain']])
  assert.deepEqual(stopped.mission.ledger.confirmed, [])
  await rejected
  assert.equal((await flow({ op: 'observe', app: 'Fixture' })).status, 'observed')
  const calls = hostCalls
  release()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(hostCalls, calls)
  assert.equal(d.calls.filter(call => call.method === 'invoke').length, 0)
  assert.deepEqual((await flow({ op: 'history' })).runs.map(run => run.status), ['cancelled', 'succeeded'])
})

test('a late provider rejection after steer belongs to the old goal and the new goal re-plans', async () => {
  const d = fixture()
  let entered, rejectOld
  const started = new Promise(resolve => { entered = resolve })
  const gate = new Promise((_, reject) => { rejectOld = reject })
  gate.catch(() => {})
  let pending = true
  let reads = 0
  const goals = []
  const flow = connectFlow(() => ({ cua: async ({ method, params }) => {
    if (method === 'getState') reads++
    if (method === 'getState' && pending) {
      pending = false
      entered()
      await gate
    }
    return d.call(method, params, new AbortController().signal)
  } }), async function* (request) {
    goals.push(request.goal)
    yield output('find Increment\n')
    yield finish
  })
  const task = flow({ op: 'task', app: 'Fixture', windowId: 'main', goal: 'old goal', mode: 'preview' })
  await started
  const steered = flow.steer('new goal')
  assert.equal(steered.mission.version, 2)
  assert.equal(steered.mission.status, 'active')
  rejectOld(Object.assign(new Error('late provider read failure'), { code: 'NATIVE_READ' }))
  assert.equal((await task).status, 'preview')
  assert.deepEqual(goals, ['new goal'])
  assert.equal(reads, 2)
  assert.equal(d.calls.filter(call => call.method === 'getState').length, 1)
  assert.deepEqual((await flow({ op: 'history' })).runs.map(run => run.status), ['succeeded'])
})

test('a rejected old-version write stays uncertain after steer and is not replayed under the new goal', async () => {
  const d = fixture()
  let entered, rejectOld, reachedPlan
  const started = new Promise(resolve => { entered = resolve })
  const planning = new Promise(resolve => { reachedPlan = resolve })
  const gate = new Promise((_, reject) => { rejectOld = reject })
  gate.catch(() => {})
  let releasePlan
  const planGate = new Promise(resolve => { releasePlan = resolve })
  let pending = true
  let hostWrites = 0
  const flow = connectFlow(() => ({
    cua: async ({ method, params }) => {
      if (method === 'invoke') hostWrites++
      if (method === 'invoke' && pending) {
        pending = false
        entered()
        await gate
      }
      return d.call(method, params, new AbortController().signal)
    },
    ask_user_question: async ({ questions: [q] }) => ({ answers: [{ id: q.id, selected: ['Allow once'] }] }),
  }), async function* (request) {
    if (request.goal === 'old goal') {
      yield output('invoke 1\n')
      yield finish
      return
    }
    reachedPlan()
    await planGate
    yield output('find Increment\n')
    yield finish
  })
  const task = flow({ op: 'task', app: 'Fixture', windowId: 'main', goal: 'old goal', mode: 'background' })
  const rejected = assert.rejects(task, error => error.code === 'MISSION_TERMINAL')
  await started
  assert.equal(flow.steer('new goal').mission.version, 2)
  rejectOld(Object.assign(new Error('late provider write failure'), { code: 'NATIVE_READ' }))
  await planning
  const stopped = await flow.stop()
  const old = stopped.mission.ledger.uncertain.filter(entry => entry.version === 1)
  assert.deepEqual(old.map(entry => [entry.method, entry.status]), [['invoke', 'uncertain']])
  assert.deepEqual(stopped.mission.ledger.confirmed, [])
  assert.equal(hostWrites, 1)
  assert.equal(d.calls.filter(call => call.method === 'invoke').length, 0)
  releasePlan()
  await rejected
  assert.equal(hostWrites, 1)
  assert.equal(d.calls.filter(call => call.method === 'invoke').length, 0)
})
