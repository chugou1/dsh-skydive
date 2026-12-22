import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { closeApp } from '../bench/apps/desktop.js'
import { cleanupTrial, guardExecution, isTransientSetupError, prepareWindow, waitForSetup } from '../bench/apps/host.js'
import { checkDocument, dataFor, promptMode, request, uniqueSaveControl, verify } from '../bench/apps/tasks.js'

function withEnv(values, run) {
  const saved = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]))
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try { return run() } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

test('Writer scoring checks the entire saved report and keeps input data outside the question', () => {
  const spec = dataFor('writer', 1)
  const xml = lines => lines.map(v => '<text:p text:style-name="Normal">'+v+'</text:p>').join('')
  assert.equal(checkDocument(xml(spec.expected), spec.expected), true)
  for (const lines of [spec.original, spec.expected.slice(0, -1), [...spec.expected, ''], spec.expected.toReversed()]) {
    assert.equal(checkDocument(xml(lines), spec.expected), false)
  }
  for (const group of ['builtin', 'flow']) {
    const prompt = request(spec, { name: 'LibreOffice', selector: '123' }, group)
    assert.ok(!prompt.includes(spec.expected[1]))
    assert.ok(!prompt.includes(spec.expected[4]))
  }
})

test('Chrome appearance check requires all three settings and the unchanged fourth', () => {
  const tree = ['显示“主页”按钮', '显示书签栏', '在书签栏中显示标签页分组', '在使用 ⌘Q 退出前，先显示警告']
    .map((label, i) => 'AXCheckBox "' + label + '" = "' + Number(i !== 2) + '"')
  const pass = rows => verify({ task: 'settings' }, {}, rows.join('\n'))
  assert.equal(pass(tree), true)
  for (const i of tree.keys()) assert.equal(pass(tree.toSpliced(i, 1)), false)
  assert.equal(pass(tree.map(row => row.replace('= "0"', '= "1"'))), false)
})

test('natural prompt group is opt-in and leaves the standard and workflow prompts intact', () => {
  const spec = dataFor('writer', 0)
  const app = { name: 'LibreOffice', selector: '123' }
  withEnv({ FLOW_NATURAL: undefined, FLOW_WORKFLOW: undefined }, () => {
    assert.equal(promptMode(), 'standard')
    assert.ok(request(spec, app, 'flow').includes('一次 act'))
    assert.ok(request(spec, app, 'builtin').includes('cua.getApp'))
    assert.ok(!request(spec, app, 'flow').includes('一次 apply'))
  })
  withEnv({ FLOW_NATURAL: undefined, FLOW_WORKFLOW: '1' }, () => {
    assert.equal(promptMode(), 'workflow')
    assert.ok(request(spec, app, 'flow').includes('一次 apply'))
    assert.ok(request(spec, app, 'builtin').includes('cua.getApp'))
  })
  withEnv({ FLOW_NATURAL: '1', FLOW_WORKFLOW: '0' }, () => {
    assert.equal(promptMode(), 'natural')
    for (const group of ['flow', 'builtin']) {
      assert.ok(!request(spec, app, group).includes('一次 act'))
      assert.ok(!request(spec, app, group).includes('一次 apply'))
    }
  })
  withEnv({ FLOW_NATURAL: '1', FLOW_WORKFLOW: '1' }, () => {
    assert.equal(promptMode(), 'natural', 'natural takes precedence over the workflow switch')
    assert.ok(!request(spec, app, 'flow').includes('apply'))
  })
})

test('natural prompts give both arms only the shared goal and boundary plus their allowed tool', () => {
  const app = { name: 'LibreOffice', selector: '123' }
  const hints = ['cua.getApp', 'pressKey', 'await ', 'mode=background', 'app=', 'replace-lines', 'replacements',
    'observe', 'apply', '一次 act', 'fill ', 'uncheck', 'rounds=', 'until', 'plan', 'query=', 'find ']
  withEnv({ FLOW_NATURAL: '1', FLOW_WORKFLOW: undefined }, () => {
    for (const [i, task] of ['writer', 'settings', 'bookmarks'].entries()) {
      const spec = dataFor(task, i)
      const flow = request(spec, app, 'flow')
      const builtin = request(spec, app, 'builtin')
      const normalized = text => text.replaceAll('cua_flow', '<tool>').replaceAll('cua_run_code', '<tool>')
      assert.equal(normalized(flow), normalized(builtin), task + ': arms differ beyond the allowed tool')
      for (const message of [flow, builtin]) {
        assert.ok(message.includes(spec.goal))
        assert.ok(message.includes(app.name) && message.includes(app.selector))
        assert.ok(message.includes('必须后台操作'))
        for (const hint of hints) assert.ok(!message.includes(hint), task + ': natural prompt contains hint ' + hint)
      }
      assert.ok(flow.includes('仅允许使用 cua_flow'))
      assert.ok(builtin.includes('仅允许使用 cua_run_code'))
      assert.ok(!flow.includes('cua_run_code'))
      assert.ok(!builtin.includes('cua_flow'))
      if (task === 'writer') {
        for (const message of [flow, builtin]) {
          assert.ok(!message.includes(spec.expected[1]))
          assert.ok(!message.includes(spec.expected[4]))
          assert.ok(!message.includes('Status: Reviewed'))
        }
      }
    }
  })
})

const writerTree = controls => [
  '- [0] AXWindow "Quarterly.odt" actions=["Raise"]',
  '  - [1] AXTextArea expanded=false valueWritable=true selectionWritable=true = "Quarterly report" selection=[0,0]',
  ...controls,
].join('\n')

function guardWriter(group, method, params, tree = writerTree(['  - [18] AXMenuButton expanded=false "Save" = "0"'])) {
  const agent = { id: 'writer-agent' }
  const state = { appHandle: 'app-1', snapshotId: 'snap-1', tree }
  const current = { agent, task: 'writer', spec: dataFor('writer', 0), row: { group, tools: [] }, state, saves: 0, toggles: 0 }
  const exec = { agent, name: 'cua', arguments: { method, params: { appHandle: 'app-1', snapshotId: 'snap-1', ...params } } }
  const result = guardExecution(exec, { current, observer: undefined, app: { name: 'LibreOffice', selector: '123' } })
  return { result, current }
}

test('Writer accepts a unique in-window Save control in both arms and counts it as a save attempt', () => {
  for (const group of ['builtin', 'flow']) {
    for (const control of ['  - [18] AXMenuButton expanded=false "Save" = "0"',
      '  - [18] AXButton "Save" actions=["Cancel"]',
      '  - [18] AXMenuItem "Save" actions=["Cancel"]',
      '  - [18] AXMenuButton "保存" = "0"']) {
      const tree = writerTree([control, '  - [19] AXMenuButton expanded=false "Save As" = "0"',
        '  - [20] AXButton "Close" actions=["Cancel"]', '  - [21] AXMenuButton "Save and publish" = "0"'])
      const { result, current } = guardWriter(group, 'invoke', { elementId: '18' }, tree)
      assert.equal(result, undefined, group + ' should allow ' + control)
      assert.equal(current.saves, 1)
    }
    const key = guardWriter(group, 'pressKey', { key: 's', modifiers: ['command'] })
    assert.equal(key.result, undefined)
    assert.equal(key.current.saves, 1)
  }
})

test('Writer still rejects close, navigation and ambiguous or lookalike controls without counting a save', () => {
  const lookalikes = [
    ['close', '  - [18] AXButton "Close" actions=["Cancel"]'],
    ['close menu', '  - [18] AXMenuItem "Close" actions=["Cancel"]'],
    ['save as', '  - [18] AXMenuButton "Save As" = "0"'],
    ['save and publish', '  - [18] AXButton "Save and publish" actions=["Cancel"]'],
    ['cancel', '  - [18] AXButton "Cancel" actions=["Cancel"]'],
  ]
  for (const group of ['builtin', 'flow']) {
    for (const [name, control] of lookalikes) {
      const { result, current } = guardWriter(group, 'invoke', { elementId: '18' }, writerTree([control]))
      assert.match(result, /Outside the requested test controls/, group + ' ' + name)
      assert.equal(current.saves, 0)
    }
    const ambiguous = writerTree(['  - [18] AXMenuButton expanded=false "Save" = "0"',
      '  - [19] AXButton "Save" actions=["Cancel"]'])
    const repeated = guardWriter(group, 'invoke', { elementId: '18' }, ambiguous)
    assert.match(repeated.result, /Outside the requested test controls/, group + ' ambiguous save')
    assert.equal(repeated.current.saves, 0)
    const close = guardWriter(group, 'pressKey', { key: 'w', modifiers: ['command'] })
    assert.match(close.result, /Only approved controls from the current tree/, group + ' cmd+w')
    assert.equal(close.current.saves, 0)
    assert.equal(guardWriter(group, 'click', { elementId: '1' }).result, undefined)
    assert.equal(guardWriter(group, 'paste', { text: 'Quarterly report\nAccount: Kite' }).result, undefined)
    assert.match(guardWriter(group, 'setValue', { elementId: '1', value: 'x' }).result, /Outside the requested test controls/)
  }
})

test('unique Save control matching is exact and requires a single match', () => {
  const save = '  - [18] AXMenuButton expanded=false "Save" = "0"'
  assert.equal(uniqueSaveControl(save, save), true)
  assert.equal(uniqueSaveControl(save, save + '\n' + save.replace('18', '19')), false)
  assert.equal(uniqueSaveControl('  - [18] AXMenuButton expanded=false "Save As" = "0"', save), false)
})

test('read-only discovery needs no prior window state; input and other apps stay blocked', () => {
  const agent = { id: 'discovery-agent' }
  const app = { name: 'Google Chrome', selector: '4242' }
  const exec = (method, params = {}, withState = false) => {
    const current = { agent, task: 'settings', spec: dataFor('settings', 0), row: { group: 'builtin', tools: [] },
      saves: 0, toggles: 0, ...(withState ? { state: { appHandle: 'app-1', snapshotId: 'snap-1',
        tree: '- [7] AXCheckBox "显示书签栏" = "0"' } } : {}) }
    return guardExecution({ agent, name: 'cua', arguments: { method, params } }, { current, observer: undefined, app })
  }
  for (const method of ['getCapabilities', 'listApps', 'findApps', 'listWindows', 'getState',
    'listActions', 'getActionSchema']) {
    assert.equal(exec(method, {}, false), undefined, method)
  }
  assert.equal(exec('getApp', { selector: '4242' }, false), undefined)
  assert.match(exec('getApp', { selector: 'other' }, false), /Read the assigned window before input/)
  assert.match(exec('launchApp', { selector: '4242' }, false), /Read the assigned window before input/)
  assert.match(exec('invoke', { appHandle: 'app-1', snapshotId: 'snap-1', elementId: '7' }, false),
    /Read the assigned window before input/)
  assert.match(exec('invoke', { appHandle: 'wrong', snapshotId: 'snap-1', elementId: '7' }, true),
    /Read the assigned window before input/)
  assert.equal(exec('invoke', { appHandle: 'app-1', snapshotId: 'snap-1', elementId: '7' }, true), undefined)
  assert.match(exec('invoke', { appHandle: 'app-1', snapshotId: 'snap-1', elementId: '99' }, true),
    /Outside the requested test controls/)
})

test('performAction counts as a control action for allowed settings, writer and bookmark targets', () => {
  const toggle = '  - [127] AXCheckBox subrole=AXToggleButton description="显示“主页”按钮" = "0"'
  const settings = guardTask('settings', 'performAction', { elementId: '127', action: 'AXPress' },
    ['- [0] AXWindow "设置 - 外观"', toggle, '  - [129] AXCheckBox "其他" = "0"'])
  assert.equal(settings.result, undefined)
  assert.equal(settings.current.toggles, 1)
  for (const [task, control, field] of [
    ['writer', '  - [18] AXMenuButton expanded=false "Save" = "0"', 'saves'],
    ['bookmarks', '  - [29] AXButton description="保存" actions=["AXPress"]', 'saves'],
    ['bookmarks', '  - [52] AXPopUpButton description="Project notes 的操作" actions=["AXPress"]', 'toggles'],
  ]) {
    const { result, current } = guardTask(task, 'performAction', { elementId: control.match(/\[(\d+)\]/)[1], action: 'AXPress' },
      ['- [0] AXWindow "Test"', control])
    assert.equal(result, undefined, task + ' allowed ' + control)
    if (field === 'saves') assert.equal(current.saves, 1)
  }
  const outsider = guardTask('writer', 'performAction', { elementId: '18', action: 'AXPress' },
    ['- [0] AXWindow "Test"', '  - [18] AXButton "Close" actions=["AXPress"]'])
  assert.match(outsider.result, /Outside the requested test controls/)
  assert.equal(outsider.current.saves, 0)
})

function guardTask(task, method, extra, rows) {
  const agent = { id: 'task-agent' }
  const tree = rows.join('\n')
  const state = { appHandle: 'app-1', snapshotId: 'snap-1', tree }
  const current = { agent, task, spec: dataFor(task, 0), row: { group: 'flow', tools: [] }, state, saves: 0, toggles: 0 }
  const exec = { agent, name: 'cua', arguments: { method, params: { appHandle: 'app-1', snapshotId: 'snap-1', ...extra } } }
  const result = guardExecution(exec, { current, observer: undefined, app: { name: 'Test App', selector: '321' } })
  return { result, current }
}

test('setup waits are bounded, retry only transient accessibility failures and keep the last error', async () => {
  let attempts = 0
  const value = await waitForSetup('test ready', async () => {
    attempts++
    if (attempts < 3) throw new Error('code run failed: ToolCallError: NATIVE_ERROR: Accessibility read AXFocusedWindow failed with error -25204')
    return 'ready'
  }, { timeoutMs: 1000, intervalMs: 1 })
  assert.equal(value, 'ready')
  assert.equal(attempts, 3)

  let fatal = 0
  await assert.rejects(waitForSetup('fatal', async () => { fatal++; throw new Error('Application not found') },
    { timeoutMs: 1000, intervalMs: 1 }), /Application not found/)
  assert.equal(fatal, 1)

  let transient = 0
  await assert.rejects(waitForSetup('shortcut', async () => {
    transient++
    throw new Error('NATIVE_ERROR: Accessibility read AXFocusedWindow failed with error -25204')
  }, { timeoutMs: 15, intervalMs: 5 }), /NATIVE_ERROR/)
  assert.ok(transient > 1)

  let polls = 0
  await assert.rejects(waitForSetup('Window did not initialize: writer', async () => { polls++; return '' },
    { timeoutMs: 15, intervalMs: 5 }), /Window did not initialize: writer/)
  assert.ok(polls > 1)
  assert.equal(isTransientSetupError('NATIVE_ERROR: Accessibility read AXFocusedWindow failed with error -25204'), true)
  assert.equal(isTransientSetupError('Outside the requested test controls'), false)
})

test('prepareWindow waits for a visible window and retries a transient setup shortcut', async () => {
  const spec = dataFor('settings', 0)
  const app = { name: 'Google Chrome', selector: '4242' }
  const calls = []
  let windows = 0, shortcuts = 0, contents = 0
  const program = async code => {
    if (code.startsWith('var a=await cua.getApp')) { calls.push('getApp'); return '' }
    if (code.includes('var ready=false')) {
      calls.push('window'); windows++
      return windows === 1 ? 'false\n' : 'true\n'
    }
    if (code === 'await a.pressKey(",",["command"])') {
      calls.push('shortcut'); shortcuts++
      if (shortcuts === 1) throw new Error('code run failed (exception): ToolCallError: NATIVE_ERROR: Accessibility read AXFocusedWindow failed with error -25204')
      return ''
    }
    if (code.includes('if(t.includes(')) {
      calls.push('content'); contents++
      return contents === 1 ? '' : '- [0] AXWindow "Settings"\n- AXCheckBox "显示书签栏" = "1"\n  - 外观'
    }
    throw new Error('Unexpected setup program: ' + code)
  }
  const initial = await prepareWindow(spec, app, { program, intervalMs: 1, shortcutIntervalMs: 1,
    windowMs: 500, shortcutMs: 500, contentMs: 500 })
  assert.match(initial, /外观/)
  assert.deepEqual(calls, ['getApp', 'window', 'window', 'shortcut', 'shortcut', 'content', 'content'])
})

class FakeChild extends EventEmitter {
  constructor(mode) {
    super()
    this.exitCode = null
    this.signalCode = null
    this.mode = mode
    this.signals = []
  }
  kill(signal) {
    this.signals.push(signal)
    if ((this.mode === 'term' && signal === 'SIGTERM') || (this.mode === 'kill' && signal === 'SIGKILL')) {
      queueMicrotask(() => { this.signalCode = signal; this.emit('exit', null, signal) })
    }
  }
}

test('app shutdown waits for process exit and escalates only when needed', async () => {
  const graceful = new FakeChild('term')
  await closeApp(graceful, { termMs: 100, killMs: 100 })
  assert.deepEqual(graceful.signals, ['SIGTERM'])

  const stubborn = new FakeChild('kill')
  await closeApp(stubborn, { termMs: 10, killMs: 200 })
  assert.deepEqual(stubborn.signals, ['SIGTERM', 'SIGKILL'])
  assert.equal(stubborn.signalCode, 'SIGKILL')

  const stuck = new FakeChild('none')
  await assert.rejects(closeApp(stuck, { termMs: 10, killMs: 10 }), /did not exit/)
  assert.deepEqual(stuck.signals, ['SIGTERM', 'SIGKILL'])

  const alreadyGone = new FakeChild('none')
  alreadyGone.exitCode = 0
  await closeApp(alreadyGone, { termMs: 10, killMs: 10 })
  assert.deepEqual(alreadyGone.signals, [])
})

test('closeApp does not return before a real child process has exited', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
  await closeApp(child, { termMs: 2000, killMs: 2000 })
  assert.ok(child.exitCode !== null || child.signalCode !== null)
})

test('cleanup keeps closing the app and reports errors even when teardown steps fail', async () => {
  const calls = []
  const errors = await cleanupTrial({
    owner: { dispose: async () => { calls.push('owner'); throw new Error('owner dispose failed') } },
    obs: { dispose: async () => { calls.push('observer'); throw new Error('observer dispose failed') } },
    app: { close: async () => { calls.push('app') } },
  })
  assert.deepEqual(calls, ['owner', 'observer', 'app'])
  assert.deepEqual(errors.map(e => e.message), ['owner dispose failed', 'observer dispose failed'])

  const partial = []
  const noOwner = await cleanupTrial({ obs: { dispose: async () => { partial.push('observer') } },
    app: { close: async () => { partial.push('app') } } })
  assert.deepEqual(partial, ['observer', 'app'])
  assert.deepEqual(noOwner, [])
})
