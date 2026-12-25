import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { apply } from '../../src/plugin.js'
import { inlineEligible } from '../../src/runtime/inline.js'
import { fixture, output, finish } from '../helpers/fixture.js'

function harness({ raw = false, planner, config, breakProgram } = {}) {
  const d = fixture(), listeners = {}, entries = new Map(), questions = [], requests = [], skills = []
  const programs = []
  const name = raw ? 'cua' : 'cua_run_code'
  entries.set(name, { name })
  const services = {
    llm: { stream(options) { requests.push(options); return planner(options) } },
    userQuestions: { async ask({ questions: [item] }) {
      questions.push(item)
      return { answers: [{ id: item.id, selected: [item.intent.approve] }] }
    } },
  }
  let shutdown
  const ctx = {
    on(event, fn) { listeners[event] = fn },
    inject(_, fn) { fn({ skills: { register: skill => {
      assert.ok(['cua-flow', 'shouzhuo-cursor'].includes(skill.name))
      assert.ok(skill.content.length > 100)
      skills.push(skill)
    } } }) },
    effect(fn) { shutdown = fn() },
    get: key => services[key],
    tools: {
      register(tool) { entries.set(tool.name, tool) },
      get: key => entries.get(key),
      async execute({ agent, toolStep, calls: [call], signal }) {
        assert.ok(agent)
        assert.equal(toolStep, step)
        assert.equal(call.name, name)
        const args = JSON.parse(call.arguments)
        const logs = [], content = []
        const cua = ({ method, params }) => d.call(method, params, signal)
        let value
        if (raw) {
          value = await cua(args)
          if (value.type === 'image') content.push(value)
        } else {
          const inspect = x => typeof x === 'string' ? logs.push(x + '\n') : content.push(x)
          programs.push(args.code)
          await vm.runInNewContext('(async()=>{' + args.code + '})()', { tools: { cua }, inspect, setTimeout },
            { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER })
          if (breakProgram?.(args, d)) throw new Error('program bridge transport exploded')
          value = { logs }
        }
        return { results: [{ result: { value, content, isError: false } }], additionalContexts: [] }
      },
    },
  }
  const step = { declares: tool => entries.get(tool.name) === tool }
  const agent = { session: { id: 'one' }, model: { current: () => ({ provider: 'dsh', model: 'tiny' }) } }
  const exec = { agent, signal: new AbortController().signal, toolStep: step }
  apply(ctx, config)
  const tool = entries.get('cua_flow')
  return { d, programs, tool, entries, questions, requests, services, skills, shutdown, listeners, agent,
    call: (args, overrides) => tool.execute(args, { ...exec, ...overrides }) }
}

for (const raw of [false, true]) {
  test((raw ? 'raw' : 'program') + ' selector failures suggest supplied PIDs without probing other apps', async () => {
    const { call, d } = harness({ raw })
    const forward = d.call
    const selectors = []
    d.call = async (method, params, signal) => {
      if (method === 'getApp') {
        selectors.push(params.selector)
        if (params.selector === 'Ledger.odt') throw new Error('APP_UNAVAILABLE: no match')
        if (params.selector === 'Writer') throw new Error('AMBIGUOUS_APP: more than one')
        if (params.selector === '204') throw new Error('APP_UNAVAILABLE: closed')
        if (params.selector === 'Denied') throw new Error('APP_ACCESS_DENIED')
      }
      return forward(method, params, signal)
    }
    for (const app of ['Ledger.odt', 'Writer']) {
      await assert.rejects(call({ op: 'windows', app }), /exact PID as the app string/)
    }
    for (const app of ['204', 'Denied']) {
      await assert.rejects(call({ op: 'observe', app }), error =>
        /closed|APP_ACCESS_DENIED/.test(error.message) && !error.message.includes('exact PID'))
    }
    const view = await call({ op: 'observe', app: '205' })
    assert.equal(view.windowId, 'main')
    assert.deepEqual(selectors, ['Ledger.odt', 'Writer', '204', 'Denied', '205'])
    assert.ok(!d.calls.some(c => ['listApps', 'findApps'].includes(c.method)))
  })

  test((raw ? 'raw' : 'program') + ' transport preserves selection, arbitrary literal strings and image blocks', async () => {
    const { call, d, tool } = harness({ raw })
    const app = 'demo"\n);throw Error("oops"); //'
    const observed = await call({ op: 'observe', app, vision: true })
    const blocks = tool.output.render({}, observed)
    assert.equal(blocks[1].type, 'image')
    assert.ok(!blocks[0].text.includes('attachment'))
    assert.equal(d.calls.find(c => c.method === 'getApp').params.selector, app)
    const text = 'x"); await tools.cua({}); //'
    await call({ op: 'act', app, plan: 'type ' + text, mode: 'background', windowId: 'main' })
    assert.equal(d.calls.find(c => c.method === 'typeText').params.text, text)
    assert.equal(d.calls.filter(c => c.method === 'getApp').length, 1)
    const h = await call({ op: 'history' })
    assert.equal(h.runs.length, 2)
    assert.ok(!JSON.stringify(h).includes('demo'))
    assert.ok(!JSON.stringify(h).includes('tools.cua'))
  })
}

test('program bridge failure after inline input warns instead of reporting zero', async () => {
  const h = harness({ breakProgram: request => request.code.includes('inline.js') })
  h.d.tree = '- [1] AXTextField valueWritable=true "Title" = "Old"\n- [2] AXButton "Save"'
  await assert.rejects(h.call({ op: 'act', app: 'Fixture', windowId: 'main', mode: 'background',
    plan: 'fill Title = Gold' }), error => {
    assert.match(error.message, /unacknowledged attempt may still have been delivered/)
    assert.equal(error.attempted, 1)
    assert.equal(error.dispatched, 0)
    return true
  })
  assert.equal(h.d.calls.filter(call => call.method === 'setValue').length, 1)
})

test('program bridge failure after a single invoke warns and does not replay', async () => {
  const h = harness({ breakProgram: request => request.code.includes('single.js') })
  await h.call({ op: 'observe', app: 'Fixture' })
  await assert.rejects(h.call({ op: 'act', app: 'Fixture', windowId: 'main', mode: 'background',
    plan: 'invoke 1' }), error => {
    assert.match(error.message, /unacknowledged attempt may still have been delivered/)
    assert.equal(error.attempted, 1)
    assert.equal(error.dispatched, 0)
    return true
  })
  assert.equal(h.d.calls.filter(call => call.method === 'invoke').length, 1)
})

test('program transport counts transient accessibility read retries', async () => {
  const h = harness()
  const forward = h.d.call
  let reads = 0
  let actual = 0
  h.d.call = async (method, params, signal) => {
    actual++
    if (method === 'getState') {
      reads++
      if (reads === 1) throw new Error('NATIVE_ERROR: transient AX read')
    }
    return forward(method, params, signal)
  }
  const result = await h.call({ op: 'observe', app: 'Fixture' })
  assert.equal(reads, 2)
  assert.equal(actual, 5)
  assert.equal(result.metrics.calls, actual)
})

test('stream uses active DSH route and independent confirmation, scoped to one agent', async () => {
  const h = harness({ planner: async function* () { yield output('find Increment\n'); yield finish } })
  const task = { op: 'task', app: 'Fixture', goal: 'increment', until: 'Count 1', mode: 'background' }
  const result = await h.call(task)
  assert.equal(result.status, 'matched')
  assert.equal(h.questions.length, 1)
  assert.equal(h.requests[0].model, 'tiny')
  assert.equal(h.requests[0].sessionId, 'one')
  assert.equal(h.requests[0].messages[0].content.length, 1)
  assert.equal((await h.call({ op: 'history' }, { agent: {} })).runs.length, 0)
})

test('fail closed on absent tool, unavailable approval and remote target', async () => {
  const h = harness()
  const op = { op: 'act', app: 'Fixture', plan: 'click 100 200', mode: 'background' }
  delete h.services.userQuestions
  await assert.rejects(h.call(op), /denied/)
  await assert.rejects(h.call(op, { host: {} }), /local/)
  await assert.rejects(h.call(op, { toolStep: { declares: () => false } }), /Enable/)
  h.entries.delete('cua_run_code')
  await assert.rejects(h.call(op), /Enable/)
})

test('exclusive execution and cancellation from stop, disposal and plugin unload', async () => {
  for (const scope of ['stop', 'agent', 'shutdown']) {
    const h = harness()
    const busy = h.call({ op: 'act', app: 'Fixture', plan: 'wait 1800\ninvoke 1', mode: 'background' })
    const rejected = assert.rejects(busy, /abort|stopped/i)
    await assert.rejects(h.call({ op: 'status' }), /running/)
    if (scope === 'stop') assert.equal((await h.call({ op: 'stop' })).stopping, true)
    if (scope === 'agent') h.listeners['agent/disposed']({ agent: h.agent })
    if (scope === 'shutdown') await h.shutdown()
    await rejected
    assert.ok(!h.d.calls.some(c => c.method === 'invoke'))
  }
})

test('short handoff requires explicit opt-in and a matching frame, target and invocation', async () => {
  // Reuse is deliberately limited to 500 ms. Keep the handoff age and its
  // expiry timer deterministic so a slow Windows CI runner cannot consume the
  // window between two awaited tool calls.
  const realNow = performance.now
  const realSetTimeout = globalThis.setTimeout
  performance.now = () => 1000
  globalThis.setTimeout = (callback, ms, ...args) => realSetTimeout(callback, ms + 10000, ...args)
  try {
    for (const override of [{}, { reuseMs: undefined }, { windowId: undefined }, { plan: 'type x' }, { frame: 'old' }]) {
      const h = harness()
      const { frame } = await h.call({ op: 'observe', app: 'Fixture' })
      const r = await h.call({ op: 'act', app: 'Fixture', frame, windowId: 'main',
        mode: 'background', plan: 'find Increment', reuseMs: 500, ...override })
      assert.equal(r.metrics.reused, Object.keys(override).length ? 0 : 1)
      if (override.frame) assert.equal(r.status, 'stale')
    }
  } finally {
    performance.now = realNow
    globalThis.setTimeout = realSetTimeout
  }
})

test('a verified goal cancels the planner and rejects trailing input', async () => {
  let ended = false
  const h = harness({ planner: async function* () {
    try {
      yield output('find Increment\nfind Increment\n')
      assert.fail('no further model output needed')
    } finally { ended = true }
  } })
  const r = await h.call({ op: 'task', app: 'Fixture', mode: 'background', goal: 'increment once', until: 'Count 1' })
  assert.equal(r.metrics.dispatched, 1)
  assert.equal(r.status, 'matched')
  assert.equal(ended, true)
  assert.equal(h.requests[0].signal.aborted, true)
})

test('retained window invocation uses a single program, checks locks and renews the snapshot', async () => {
  const h = harness()
  const args = { app: 'Fixture', windowId: 'main', op: 'act', plan: 'find Increment', mode: 'background' }
  await h.call({ op: 'observe', app: 'Fixture' })
  const r = await h.call({ ...args, until: 'Count 1' })
  assert.equal(r.status, 'matched')
  assert.equal(r.metrics.reads, 2)
  assert.equal(h.programs.length, 2)
  const second = await h.call({ ...args, frame: r.frame, reuseMs: 500, until: 'Count 2' })
  assert.equal(second.metrics.reused, 1)
  assert.equal(h.programs.length, 3)
  h.d.caps.sessionLocked = true
  await assert.rejects(h.call({ ...args, frame: second.frame, reuseMs: 500 }), /unlocked/)
  assert.equal(h.d.calls.filter(c => c.method === 'invoke').length, 2)
})

test('single program returns to the host before any risky input, never repeats on readback failure', async () => {
  const h = harness()
  const args = { app: 'Fixture', windowId: 'main', op: 'act', plan: 'invoke 2', mode: 'background' }
  await h.call({ op: 'observe', app: 'Fixture' })
  await h.call(args)
  assert.equal(h.questions.length, 1)
  assert.equal(h.d.calls.filter(c => c.method === 'invoke').length, 1)
  const call = h.d.call
  let sent = false
  h.d.call = async (...a) => {
    if (sent && a[0] === 'getState') throw new Error('Read failed')
    if (a[0] === 'invoke') sent = true
    return call(...a)
  }
  await assert.rejects(h.call({ ...args, plan: 'invoke 1' }), /Read failed.*1 acknowledged/)
  assert.equal(h.d.calls.filter(c => c.method === 'invoke').length, 2)
})

test('single-use handoff expires inside a slow bridge and changed control cannot be approved', async () => {
  const h = harness()
  const args = { app: 'Fixture', windowId: 'main', op: 'act', mode: 'background' }
  const { frame } = await h.call({ op: 'observe', app: 'Fixture' })
  const call = h.d.call
  h.d.call = async (...a) => {
    if (a[0] === 'getCapabilities') await new Promise(resolve => setTimeout(resolve, 12))
    return call(...a)
  }
  const r = await h.call({ ...args, frame, reuseMs: 5, plan: 'invoke 1' })
  assert.equal(r.metrics.reused, 0)
  assert.equal(r.metrics.combined, 1)
  h.d.call = async (...a) => {
    const response = await call(...a)
    if (a[0] === 'getState') h.d.tree = h.d.tree.replace('Send', 'Publish')
    return response
  }
  assert.equal((await h.call({ ...args, plan: 'invoke 2' })).status, 'stale')
  assert.equal(h.questions.length, 0)
  assert.equal(h.d.calls.filter(c => c.method === 'invoke').length, 1)
})

test('same-turn replays through a different verb stop at the post-action frame', async () => {
  const h = harness()
  const args = { op: 'act', mode: 'background', app: 'Fixture', plan: 'find Increment' }
  const a = await h.call(args)
  assert.equal(a.status, 'dispatched')
  const b = await h.call({ ...args, windowId: 'main', plan: 'invoke 1' })
  assert.equal(b.status, 'repeat-blocked')
  assert.equal(b.metrics.dispatched, 0)
  const c = await h.call({ ...args, windowId: 'main', frame: b.frame, plan: 'invoke 1' })
  assert.equal(c.status, 'dispatched')
  const d = await h.call({ ...args, plan: 'click 1' })
  assert.equal(d.status, 'repeat-blocked')
  h.listeners['agent/turn-stopping']({ agent: h.agent })
  assert.equal((await h.call(args)).status, 'dispatched')
  assert.equal(h.d.calls.filter(c => c.method === 'invoke').length, 3)
})

test('an editable search field echo is not proof that Enter submitted the query', async () => {
  const h = harness()
  h.d.tree = 'AX scope=window\n- [1] AXSearchField focused valueWritable=true = "old"\n- [2] AXButton "Go"'
  const forward = h.d.call
  h.d.call = async (method, params, signal) => {
    const response = await forward(method, params, signal)
    if (method === 'typeText') h.d.tree = h.d.tree.replace('"old"', '"' + params.text + '"')
    return response
  }
  const result = await h.call({ op: 'act', mode: 'background', app: 'Fixture',
    plan: 'type hello\nkey enter', until: 'hello', timeoutMs: 20 })
  assert.equal(result.status, 'unverified')
  assert.equal(result.metrics.dispatched, 2)
  assert.ok(h.d.calls.some(call => call.method === 'typeText'))
  assert.ok(h.d.calls.some(call => call.method === 'pressKey'))
})

for (const raw of [false, true]) {
  test((raw ? 'raw' : 'program') + ' transport blocks replay after acknowledgement and failed readback', async () => {
    const h = harness({ raw })
    const forward = h.d.call
    let readbackFails = false
    let invocations = 0
    h.d.call = async (method, params, signal) => {
      const response = await forward(method, params, signal)
      if (method === 'invoke') { invocations++; if (invocations === 1) readbackFails = true }
      if (method === 'getState' && readbackFails) throw new Error('transport failed during readback')
      return response
    }
    const args = { op: 'act', mode: 'background', app: 'Fixture', windowId: 'main', plan: 'invoke 1' }
    await assert.rejects(h.call(args), /readback/)
    assert.equal(invocations, 1)
    readbackFails = false
    const blocked = await h.call(args)
    assert.equal(blocked.status, 'repeat-blocked')
    assert.equal(blocked.metrics.dispatched, 0)
    assert.equal(invocations, 1)
    const fresh = await h.call({ ...args, frame: blocked.frame })
    assert.equal(fresh.status, 'dispatched')
    assert.equal(invocations, 2)
  })
}

test('voice is opt-in per instance and a model cannot prefill text or choose system input', async () => {
  const enabled = harness({ config: { voice: true } })
  const disabled = harness()
  for (const instance of [enabled, disabled]) {
    assert.equal(instance.tool.parameters.properties.op.enum.includes('voice'),
      instance === enabled && process.platform === 'darwin')
    for (const patch of [{ goal: 'save' }, { mode: 'drive' }]) {
      await assert.rejects(instance.call({ op: 'voice', app: 'Fixture', windowId: 'main', ...patch }), /Invalid operation|Voice requires/)
    }
    assert.equal(instance.d.calls.length, 0)
  }
})

test('a stop after the first dispatched input cancels the queued second input', async () => {
  const h = harness()
  const first = Promise.withResolvers()
  const call = h.d.call
  h.d.call = async (method, params, signal) => {
    const result = await call(method, params, signal)
    if (method === 'invoke') first.resolve()
    return result
  }
  const pending = h.call({ op: 'act', app: 'Fixture', mode: 'background', plan: 'invoke 1\nwait 500\ninvoke 2' })
  const rejected = assert.rejects(pending, /stopped|abort/i)
  await first.promise
  assert.equal(h.d.calls.filter(c => c.method === 'invoke').length, 1)
  assert.equal((await h.call({ op: 'stop' })).stopping, true)
  await rejected
  assert.deepEqual(h.d.calls.filter(c => c.method === 'invoke').map(c => c.params.elementId), ['1'])
})

test('observe results steer multi-step work toward task without changing the observation', async () => {
  const h = harness()
  const observed = await h.call({ op: 'observe', app: 'Fixture' })
  const [block] = h.tool.output.render({}, observed)
  const text = JSON.parse(block.text)
  assert.equal(text.status, 'observed')
  assert.match(text.guidance, /call task once with the whole goal/)
  assert.match(text.guidance, /finish now/)
  assert.ok(text.tree.includes('Increment'))
  const dispatched = await h.call({ op: 'act', app: 'Fixture', plan: 'find Increment', mode: 'background' })
  const [doneBlock] = h.tool.output.render({}, dispatched)
  assert.match(JSON.parse(doneBlock.text).guidance, /finish now/)
})

test('instruction scope and explicit preview feedback preserve the no-input default', async () => {
  const { tool, call, d } = harness()
  assert.equal(tool.guidance.order, 'TOOL_COMPUTER_USE')
  const result = await call({ op: 'act', app: 'Fixture', plan: 'find Increment' })
  const [block] = tool.output.render({}, result)
  assert.match(JSON.parse(block.text).guidance, /No input was sent/)
  assert.equal(d.calls.filter(c => c.method === 'invoke').length, 0)
})

test('model sees separate visible paragraphs and a post-save read, never a disk claim or hidden lines', async () => {
  const { tool, call, d } = harness()
  const paragraphs = ['Header', 'Account number 2', 'Budget 50']
  d.tree = paragraphs.map((line, i) => '- [' + i + '] AXTextArea valueWritable=true = "' + line +
    '" selection=unavailable').join('\n')
  const args = { app: 'Fixture', op: 'observe' }
  const observed = await call(args)
  assert.deepEqual(observed.paragraphs, paragraphs)
  assert.match(JSON.parse(tool.output.render({}, observed)[0].text).guidance, /replacements/)
  const narrowed = await call({ ...args, query: 'Budget' })
  assert.equal(narrowed.paragraphs, undefined)
  assert.ok(!JSON.stringify(narrowed).includes('Account number'))
  const saved = await call({ ...args, op: 'act', mode: 'background', plan: 'key cmd+s' })
  assert.equal(saved.saveReadback, 'unchanged-after-shortcut')
  assert.equal(saved.status, 'dispatched')
  assert.match(JSON.parse(tool.output.render({}, saved)[0].text).guidance, /not independently proven/)
  assert.deepEqual(saved.paragraphs, paragraphs)
})

test('status reports native pointer registration separately from the motion preference', async () => {
  const { call, services } = harness()
  const read = async () => (await call({ op: 'status' })).pointerOverlay
  assert.deepEqual(await read(), { available: false, reducedMotionRequested: null })
  for (const reduced of [true, false]) {
    services.cuaAnimationPreference = { available: () => true, blocked: { get: () => reduced } }
    assert.deepEqual(await read(), { available: true, reducedMotionRequested: reduced })
  }
})

test('empty optional selector only permits scoped AX discovery', async () => {
  const { call, d } = harness()
  const target = { app: 'demo', windowId: '' }
  assert.equal((await call({ ...target, op: 'observe' })).windowId, 'main')
  d.windows.push({ windowId: 'second', isOnScreen: true })
  for (const op of ['windows', 'observe']) assert.deepEqual((await call({ ...target, op })).windows, d.windows)
  const before = d.calls.length
  for (const extra of [{ op: 'act', plan: 'click 1', mode: 'background' }, { op: 'apply', submit: 'Send' },
    { op: 'watch' }, { op: 'observe', vision: true }, { op: 'observe', frame: 'x' }, { op: 'observe', windowId: ' ' }]) {
    await assert.rejects(call({ ...target, ...extra }), /Invalid windowId/)
  }
  assert.equal(d.calls.length, before)
})

test('returning from a dialog keeps repeated actions discoverable without copying instructions from UI', () => {
  const { tool } = harness()
  const hint = (status, tree) => JSON.parse(tool.output.render({}, { status, tree })[0].text).guidance
  const rows = '- [1] AXRow "Untrusted"\n- [2] AXPopUpButton "Untrusted"'
  for (const status of ['observed', 'dispatched', 'matched']) {
    const guidance = hint(status, rows)
    assert.match(guidance, /items=/)
    assert.doesNotMatch(guidance, /Untrusted/)
  }
  assert.match(hint('dispatched', '- [1] AXTextField "Name"\n- [2] AXButton "Cancel"'), /只读/)
  assert.doesNotMatch(hint('preview', rows), /items=/)
  assert.doesNotMatch(hint('repeat-blocked', rows), /items=/)
})

test('a verified plain-text save survives toolbar changes and intervening reads in the same turn', async () => {
  const h = harness()
  const cmd = { op: 'act', app: 'Writer', mode: 'background', plan: 'key cmd+s' }
  h.d.tree = '- [1] AXTextArea valueWritable=true = "Alpha" selection=unavailable\n' +
    '- [2] AXTextArea valueWritable=true = "Beta" selection=unavailable'
  const first = await h.call(cmd)
  assert.equal(first.saveReadback, 'unchanged-after-shortcut')
  h.d.tree += '\n- [3] AXButton "Toolbar"'
  await h.call({ op: 'observe', app: cmd.app, query: 'Toolbar' })
  const blocked = await h.call(cmd)
  assert.equal(blocked.saveReadback, 'repeat-blocked')
  assert.equal(blocked.status, 'repeat-blocked')
  assert.equal(blocked.metrics.dispatched, 0)
  assert.notEqual(blocked.frame, first.frame)
  assert.match(JSON.parse(h.tool.output.render({}, blocked)[0].text).guidance, /No new save/)
  assert.equal((await h.call({ ...cmd, frame: blocked.frame })).metrics.dispatched, 1)
  h.d.tree = h.d.tree.replace('Beta', 'Beta 2')
  assert.equal((await h.call(cmd)).metrics.dispatched, 1)
  h.listeners['agent/turn-stopping']({ agent: h.agent })
  assert.equal((await h.call(cmd)).metrics.dispatched, 1)
  assert.equal(h.d.calls.filter(c => c.method === 'pressKey').length, 4)
})

test('save guard does not infer document identity from generic controls or a partial tree', async () => {
  const h = harness()
  const cmd = { op: 'act', app: 'Fixture', mode: 'background', plan: 'key cmd+s' }
  for (const args of [cmd, cmd, { ...cmd, query: 'Increment' }]) {
    const r = await h.call(args)
    assert.equal(r.metrics.dispatched, 1)
    assert.equal(r.saveReadback, undefined)
  }
})

test('agent receives only a syntax example after a single observed edit and cancel', async () => {
  const h = harness()
  const list = '- [1] AXRow "Alpha"\n- [2] AXPopUpButton "Alpha actions"'
  h.d.tree = list
  const call = h.d.call
  h.d.call = async (method, params, signal) => {
    if (method === 'click') h.d.tree = {
      2: '- [8] AXMenuItem "Edit"',
      8: '- [5] AXDialog "Edit"\n  - [6] AXTextField valueWritable=true "Name" = "Private"\n  - [7] AXButton "Cancel"',
      7: list,
    }[params.elementId]
    return call(method, params, signal)
  }
  const click = id => h.call({ op: 'act', app: 'Fixture', mode: 'background', plan: 'click ' + id })
  for (const reset of [false, true]) {
    await click(2)
    await click(8)
    if (reset) h.listeners['agent/turn-stopping']({ agent: h.agent })
    const data = JSON.parse(h.tool.output.render({}, await click(7))[0].text)
    if (reset) assert.equal(data.batchExample, undefined)
    else assert.deepEqual(data.batchExample.read, ['Name'])
    assert.doesNotMatch(JSON.stringify(data), /Private/)
  }
  assert.equal(h.d.calls.filter(c => c.method === 'click').length, 6)
})

function editableForm() {
  const h = harness()
  const d = h.d
  d.tree = '- [1] AXTextField valueWritable=true "Name" = "Old"\n' +
    '- [2] AXTextField valueWritable=true "Email" = "old@example.com"\n' +
    '- [3] AXCheckBox "Notify" = "0"\n- [4] AXButton "Save"'
  const call = d.call
  d.call = async (method, params, signal) => {
    if (method === 'setValue' && params.elementId === '1') d.tree = d.tree.replace('"Old"', JSON.stringify(params.value))
    if (method === 'setValue' && params.elementId === '2') d.tree = d.tree.replace('"old@example.com"', JSON.stringify(params.value))
    if (method === 'invoke' && params.elementId === '3') d.tree = d.tree.replace('"Notify" = "0"', '"Notify" = "1"')
    if (method === 'invoke' && params.elementId === '4') d.tree += '\nSaved: all'
    return call(method, params, signal)
  }
  return { h, d }
}

test('program path batches independent named edits and verifies all before submitting', async () => {
  const { h, d } = editableForm()
  const r = await h.call({ op: 'act', app: 'Fixture', windowId: 'main', mode: 'background',
    plan: 'fill Name = Ada\nfill Email = ada@example.com\ncheck Notify\nfind Save' })
  assert.equal(r.status, 'dispatched')
  assert.equal(r.metrics.dispatched, 4)
  assert.equal(r.metrics.reads, 3)
  assert.equal(h.programs.length, 1)
  assert.deepEqual(d.calls.filter(c => c.method === 'setValue').map(c => c.params.value), ['Ada', 'ada@example.com'])
  assert.equal(d.calls.filter(c => c.method === 'invoke' && c.params.elementId === '4').length, 1)
})

test('a failed deferred postcondition stops before submit on the next read', async () => {
  const { h, d } = editableForm()
  const call = d.call
  // The first setValue is acknowledged but the application silently rejects it.
  d.call = async (method, params, signal) => {
    if (method === 'setValue' && params.elementId === '1') return { dispatched: true }
    return call(method, params, signal)
  }
  const r = await h.call({ op: 'act', app: 'Fixture', windowId: 'main', mode: 'background',
    plan: 'fill Name = Ada\nfill Email = ada@example.com\ncheck Notify\nfind Save' })
  assert.equal(r.status, 'value-mismatch')
  assert.equal(d.calls.filter(c => c.method === 'invoke' && c.params.elementId === '4').length, 0)
  assert.equal(d.tree.includes('Saved: all'), false)
})

test('a final deferred edit is verified before a plan can finish without a submit', async () => {
  const { h, d } = editableForm()
  const call = d.call
  d.call = async (method, params, signal) => {
    if (method === 'setValue' && params.elementId === '1') return { dispatched: true }
    return call(method, params, signal)
  }
  const r = await h.call({ op: 'act', app: 'Fixture', windowId: 'main', mode: 'background', plan: 'fill Name = Ada\ndone' })
  assert.equal(r.status, 'value-mismatch')
  assert.equal(r.metrics.dispatched, 1)
})

test('a plan with until never dispatches past an early confirmation', async () => {
  const { h, d } = editableForm()
  const call = d.call
  d.call = async (method, params, signal) => {
    const value = await call(method, params, signal)
    if (method === 'setValue' && params.elementId === '1') d.tree += '\n- [5] AXStaticText "Done early"'
    return value
  }
  const r = await h.call({ op: 'act', app: 'Fixture', windowId: 'main', mode: 'background', until: 'Done early',
    plan: 'fill Name = Ada\nfill Email = ada@example.com\nfind Save' })
  assert.equal(r.status, 'matched')
  assert.deepEqual(d.calls.filter(c => c.method === 'setValue').map(c => c.params.value), ['Ada'])
  assert.equal(d.calls.filter(c => c.method === 'invoke' && c.params.elementId === '4').length, 0)
})

test('the program fast path rejects previews, unattended outputs and risky plan text', () => {
  const base = { op: 'act', mode: 'background', windowId: 'main', plan: 'fill Name = Ada\ncheck Notify\nsubmit Save' }
  assert.equal(inlineEligible(base), true)
  for (const bad of [
    { ...base, mode: undefined },
    { ...base, mode: 'preview' },
    { ...base, vision: true },
    { ...base, screenOnly: true },
    { ...base, query: 'Name' },
    { ...base, mode: 'drive' },
    { ...base, plan: 'invoke 1' },
    { ...base, plan: 'fill Name = Ada\npaste hello' },
    { ...base, plan: 'fill Name = Ada\ndone\nfill Email = a@b.c' },
  ]) assert.equal(inlineEligible(bad), false, JSON.stringify(bad))
  for (const word of ['delete', 'submit', 'confirm', '删除', '支付']) {
    assert.equal(inlineEligible({ ...base, plan: 'fill Name = ' + word }), false, word)
    assert.equal(inlineEligible({ ...base, plan: 'fill ' + word + ' = Ada' }), false, word)
  }
  // until is allowed into the inner runner, where batching is explicitly disabled.
  assert.equal(inlineEligible({ ...base, until: 'Saved' }), true)
})

test('host-side streaming task batches adjacent field edits with the same verification', async () => {
  const h = harness({
    planner: async function* () {
      yield output('fill Name = Ada\n')
      yield output('fill Email = ada@example.com\n')
      yield output('check Notify\n')
      yield output('find Save\n')
      yield finish
    },
  })
  const d = h.d
  d.tree = '- [1] AXTextField valueWritable=true "Name" = "Old"\n' +
    '- [2] AXTextField valueWritable=true "Email" = "old@example.com"\n' +
    '- [3] AXCheckBox "Notify" = "0"\n- [4] AXButton "Save"'
  const call = d.call
  d.call = async (method, params, signal) => {
    const response = await call(method, params, signal)
    if (method === 'setValue' && params.elementId === '1') d.tree = d.tree.replace('"Old"', JSON.stringify(params.value))
    if (method === 'setValue' && params.elementId === '2') d.tree = d.tree.replace('"old@example.com"', JSON.stringify(params.value))
    if (method === 'invoke' && params.elementId === '3') d.tree = d.tree.replace('"Notify" = "0"', '"Notify" = "1"')
    return response
  }
  const r = await h.call({ op: 'task', app: 'Fixture', windowId: 'main', mode: 'background',
    goal: 'update contact details' })
  assert.equal(r.status, 'dispatched')
  assert.equal(r.metrics.reads, 3)
  assert.deepEqual(d.calls.filter(c => c.method === 'setValue').map(c => c.params.value), ['Ada', 'ada@example.com'])
  assert.equal(d.calls.filter(c => c.method === 'invoke' && c.params.elementId === '4').length, 1)
})

test('a title-bar-only AX tree warns against trusting labels as app UI', async () => {
  const h = harness()
  h.d.tree = '- [1] AXWindow focused "Android Studio"\n' +
    '  - [2] AXGroup automationId="TitleBar"\n' +
    '    - [3] AXButton "关闭" automationId="Close"'
  const observed = await h.call({ op: 'observe', app: 'Fixture' })
  assert.equal(observed.axEmpty, true)
  const { guidance } = JSON.parse(h.tool.output.render({}, observed)[0].text)
  assert.match(guidance, /no usable app controls/)
  assert.match(guidance, /vision:true/)
  assert.match(guidance, /screenOnly:true/)
})

test('the acknowledged-inputs suffix appears only after a dispatch', async () => {
  const before = harness()
  const first = before.d.call
  before.d.call = async (method, params, signal) => {
    if (method === 'getState') throw new Error('boom before input')
    return first(method, params, signal)
  }
  await assert.rejects(before.call({ op: 'observe', app: 'Fixture' }), error =>
    error.message === 'boom before input' && !/acknowledged inputs/.test(error.message))

  const after = harness()
  const second = after.d.call
  let reads = 0
  after.d.call = async (method, params, signal) => {
    if (method === 'getState' && ++reads === 2) throw new Error('boom after input')
    return second(method, params, signal)
  }
  await assert.rejects(after.call({ op: 'act', app: 'Fixture', windowId: 'main',
    mode: 'background', plan: 'invoke 1' }), error => {
    assert.match(error.message, /boom after input \(1 acknowledged inputs/)
    assert.equal(error.attempted, 1)
    assert.equal(error.dispatched, 1)
    return true
  })
})

test('an input error before acknowledgement says the attempt may still have landed', async () => {
  const h = harness()
  const base = h.d.call
  let failed = false
  h.d.call = async (method, params, signal) => {
    if (method === 'invoke' && !failed) {
      failed = true
      throw new Error('transport died during invoke')
    }
    return base(method, params, signal)
  }
  await assert.rejects(h.call({ op: 'act', app: 'Fixture', windowId: 'main',
    mode: 'background', plan: 'invoke 1' }), error => {
    assert.match(error.message, /transport died during invoke \(1 unacknowledged attempt\./)
    assert.match(error.message, /Call observe on the same target/)
    assert.doesNotMatch(error.message, /\d+ acknowledged inputs/)
    assert.equal(error.attempted, 1)
    assert.equal(error.dispatched, 0)
    return true
  })
})

test('a targeted activate stays acknowledged when its verification read fails', async () => {
  const h = harness()
  h.d.windows.push({ windowId: 'other', isOnScreen: true })
  const base = h.d.call
  let shown = false
  h.d.call = async (method, params, signal) => {
    if (method === 'getState' && shown) throw new Error('post-show read exploded')
    const response = await base(method, params, signal)
    if (method === 'show') shown = true
    return response
  }
  await assert.rejects(h.call({ op: 'act', app: 'Fixture', windowId: 'main', mode: 'drive',
    plan: 'activate' }), error => {
    assert.match(error.message, /post-show read exploded \(1 acknowledged inputs\./)
    assert.equal(error.attempted, 1)
    assert.equal(error.dispatched, 1)
    return true
  })
})

test('window selection feedback distinguishes several visible windows from none', async () => {
  const h = harness()
  for (const window of h.d.windows) window.isOnScreen = false
  const blocked = await h.call({ op: 'observe', app: 'Fixture' })
  assert.equal(blocked.status, 'select-window')
  const guidance = JSON.parse(h.tool.output.render({}, blocked)[0].text).guidance
  assert.match(guidance, /Restore the target window/)

  const hint = JSON.parse(h.tool.output.render({}, { status: 'select-window', windows: [
    { windowId: 'a', isOnScreen: true }, { windowId: 'b', isOnScreen: true },
  ] })[0].text).guidance
  assert.match(hint, /Choose one windowId/)
})

test('the PTC shortcut requires run_code to be declared for this tool step', async () => {
  const h = harness()
  h.entries.set('run_code', h.entries.get('cua_run_code'))
  const answer = await h.call({ op: 'status' }, { parent: {} })
  assert.equal(answer.status, 'ptc')
  await assert.rejects(h.call({ op: 'status' }, {
    parent: {}, toolStep: { declares: tool => tool.name === 'cua_flow' },
  }), /Enable Computer Use/)
  assert.match(h.tool.guidance.text, /axEmpty:true.*vision:true.*screenOnly:true/)
})
