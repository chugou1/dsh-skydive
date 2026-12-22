import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { measure } from '../online/measure.js'
import { score } from '../online/report.js'
import { suites } from '../online/cases.js'
import { launch } from './desktop.js'
import { dataFor, promptMode, request, uniqueSaveControl, verify } from './tasks.js'

export const name = 'app-bench'
export const inject = ['agents', 'tools', 'llm', 'agentDefaultModel']
const inputs = new Set(['invoke', 'click', 'pressKey', 'setValue', 'paste'])
const settings = ['显示“主页”按钮', '显示书签栏', '在书签栏中显示标签页分组']
const readOnly = new Set(['getCapabilities', 'listApps', 'findApps', 'listWindows', 'getState', 'listActions', 'getActionSchema'])
const setupReady = { writer: 'Quarterly report', settings: '外观', bookmarks: 'Project notes' }
const setupShortcut = {
  settings: 'await a.pressKey(",",["command"])',
  bookmarks: 'await a.pressKey("b",["command","option"])',
}
const debugSetup = process.env.FLOW_DEBUG === '1'
const transientSetup = /NATIVE_ERROR|AXFocusedWindow|focused window|Accessibility read|window (?:not found|closed|unavailable)|no (?:on-screen |visible )?window|not ready/i

// A setup probe may be retried only for transient accessibility or
// window-not-ready failures; real errors and exhausted waits propagate.
export function isTransientSetupError(error) {
  return transientSetup.test(String(error?.message ?? error))
}

export async function waitForSetup(label, probe, { timeoutMs = 10000, intervalMs = 300 } = {}) {
  const deadline = performance.now() + timeoutMs
  let lastError
  let attempt = 0
  for (;;) {
    attempt++
    try {
      const value = await probe()
      if (value) {
        if (debugSetup && attempt > 1) console.log('SETUP ' + label + ' ready after ' + attempt + ' attempts')
        return value
      }
      lastError = undefined
    } catch (e) {
      if (!isTransientSetupError(e)) throw e
      lastError = e
      if (debugSetup) console.log('SETUP retry ' + label + ': ' + e.message)
    }
    if (performance.now() >= deadline) break
    await delay(intervalMs)
  }
  throw lastError ?? new Error(label + ' did not initialize')
}

export async function prepareWindow(spec, app, { program, intervalMs = 300, connectMs = 6000, windowMs = 10000,
  shortcutMs = 5000, shortcutIntervalMs = 600, contentMs = 10000 } = {}) {
  await waitForSetup('Application connection failed', async () => {
    await program('var a=await cua.getApp(' + JSON.stringify(app.selector) + ')')
    return true
  }, { timeoutMs: connectMs, intervalMs })
  await waitForSetup('Application window did not become readable', async () => {
    return (await program('var ws=(await a.getWindows()).filter(x=>x.isOnScreen&&x.title);var ready=false;' +
      'for(const x of ws){const c=await a.getWindow(x.windowId);if((await c.getAccessibilityTree()).length>0){ready=true;break}}' +
      'inspect(String(ready))')).trim() === 'true'
  }, { timeoutMs: windowMs, intervalMs })
  if (setupShortcut[spec.task]) {
    await waitForSetup(spec.task + ' setup shortcut failed', async () => {
      await program(setupShortcut[spec.task])
      return true
    }, { timeoutMs: shortcutMs, intervalMs: shortcutIntervalMs })
  }
  return await waitForSetup('Window did not initialize: ' + spec.task, async () => {
    return await program('var ws=(await a.getWindows()).filter(x=>x.isOnScreen&&x.title);var w;' +
      'for(const x of ws){const c=await a.getWindow(x.windowId);const t=(await c.getAccessibilityTree()).slice(0,11500);' +
      'if(t.includes(' + JSON.stringify(spec.readyText ?? setupReady[spec.task]) + ')){w=c;inspect(t);break}}')
  }, { timeoutMs: contentMs, intervalMs })
}

export function guardExecution(exec, { current, observer, app }) {
  if (exec.agent === observer && observer) return
  if (!current || exec.agent !== current.agent) return 'No active trial'
  const args = exec.arguments
  const { task, row, state } = current
  if (exec.name === 'cua_flow' && row.group === 'flow' && args.app === app.selector &&
      !args.vision && !args.screenOnly && args.mode !== 'drive') return
  if (exec.name === 'cua_run_code' && !args.sandbox_permissions && typeof args.code === 'string') {
    if (row.group === 'flow' && row.tools.at(-1) === 'cua_flow') return
    if (row.group === 'builtin' && !/\b(import|require|process|eval|Function|fetch|WebSocket|globalThis)\b/.test(args.code)) return
  }
  if (exec.name !== 'cua') return 'Only the assigned computer tool is available'
  const { method, params } = args
  if (params.useSystemInput) return 'Background only'
  if (readOnly.has(method)) return
  if (method === 'getApp' && params.selector === app.selector) return
  if (!state || params.appHandle !== state.appHandle) return 'Read the assigned window before input'
  if (task === 'writer') {
    if (method === 'pressKey' && ['a', 's'].includes(params.key) && params.modifiers?.join() === 'command') {
      if (params.key === 's') current.saves++
      return
    }
    if (method === 'paste' && params.text?.length < 500 && !params.format) return
  }
  if (params.snapshotId !== state.snapshotId || !params.elementId) return 'Only approved controls from the current tree'
  const line = state.tree.split('\n').find(r => r.includes('[' + params.elementId + '] AX')) ?? ''
  if (task === 'writer' && method === 'click' && /AXTextArea .* = "(Quarterly report|Account:|Status:|Owner:|Budget:)/.test(line)) return
  const button = ['invoke', 'click', 'performAction'].includes(method)
  if (task === 'writer' && button && uniqueSaveControl(line, state.tree)) {
    current.saves++
    return
  }
  if (task === 'settings' && button) {
    if (line.includes('AXMenuItem') && line.includes('"外观"')) return
    if (line.includes('AXCheckBox') && settings.some(name => line.includes('"' + name + '"'))) {
      current.toggles++
      return
    }
  }
  if (task === 'bookmarks') {
    if (button && /AXPopUpButton .*Project notes|AXMenuItem .*"修改|AXButton .*"保存"/.test(line)) {
      if (line.includes('"保存"')) current.saves++
      return
    }
    if (method === 'setValue' && /AXTextField .*"(名称|网址)"/.test(line) &&
        [current.spec.title, current.spec.url].includes(params.value)) return
  }
  return 'Outside the requested test controls'
}

export async function cleanupTrial({ owner, obs, app }) {
  const cleanup = []
  try { await owner?.dispose() } catch (e) { cleanup.push(e) }
  try { await obs?.dispose() } catch (e) { cleanup.push(e) }
  try { await app?.close() } catch (e) { cleanup.push(e) }
  return cleanup
}

export function apply(ctx) {
  const work = dirname(realpathSync(process.env.DSH_HOME))
  assert.match(work, /^\/private\/tmp\/desktop-apps\.\w+$/)
  assert.equal(realpathSync(process.cwd()), join(work, 'empty'))
  const route = ctx.agentDefaultModel.currentSelection()
  assert.equal(route.provider, 'deepseek-official')
  const repetitions = Number(process.env.FLOW_TRIALS ?? 2)
  assert.ok(Number.isInteger(repetitions) && repetitions >= 1 && repetitions <= 4)
  let current, observer, app
  measure(ctx, () => current, inputs, { tools: 10, models: 16 })
  ctx.on('user-questions/request', async (req, next) => {
    if (!app || (req.agent !== current?.agent && req.agent !== observer) || req.questions.length !== 1) return next()
    const [q] = req.questions
    const target = q.intent?.subject?.name
    if ((q.id === 'cua-app-access' && target === app.name) ||
        (q.id.startsWith('cua-flow-') && target === app.selector && JSON.parse(q.detail).mode === 'background')) {
      return { answers: [{ id: q.id, selected: [q.intent.approve] }] }
    }
    throw new Error('Unexpected authorization request')
  }, { global: true })

  ctx.on('tools/result', (exec, result) => {
    if (current && exec.agent === current.agent && exec.name === 'cua' &&
        exec.arguments.method === 'getState' && !result.isError) current.state = result.value
  })
  ctx.tools.guard(exec => guardExecution(exec, { current, observer, app }))

  async function send(name, args) {
    const { results } = await ctx.tools.execute({ agent: observer, signal: AbortSignal.timeout(30000),
      calls: [{ type: 'tool-call', name, id: randomUUID(), arguments: JSON.stringify(args) }] })
    const r = results[0].result
    if (r.isError) throw new Error(r.error.message)
    return r.value
  }
  async function program(code) {
    return (await send('cua_run_code', { code, description: 'Prepare or verify the temporary test window' })).logs.join('')
  }

  async function trial(group, spec, pair) {
    const obs = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd: process.cwd() } })
    observer = obs.agent
    let owner, timer, failure
    try {
      assert.equal((await send('cua_flow', { op: 'status' })).caps.sessionLocked, false, 'Desktop not available')
      for (let attempt = 0; attempt < 2; attempt++) {
        try { app = await launch(join(work, randomUUID()), spec.task, spec); break }
        catch (e) { if (attempt || e.message !== 'Isolated process ended') throw e }
      }
      await prepareWindow(spec, app, { program })
      owner = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd: process.cwd() },
        agentOptions: { ...route, reasoningEffort: 'off', maxTokens: 2048 },
        setup(scope) { scope.tools.restrict({ allow: group === 'flow' ? ['cua_flow'] : [] }) },
      })
      const { agent } = owner
      const row = { group, task: spec.task, pair, firstMs: null, totalMs: null, inputs: [], reads: 0,
        tools: [], ops: [], models: 0, plans: 0, errors: [], end: 'missing', claimed: false, verified: false }
      const message = { role: 'user', id: randomUUID(), source: { kind: 'user' },
        content: [{ type: 'text', text: request(spec, app, group) }] }
      timer = setTimeout(() => agent.cancel({ kind: 'hook', reason: 'trial timeout' }), 75000)
      current = { agent, row, task: spec.task, receipt: spec.receipt, spec, saves: 0, toggles: 0, start: performance.now() }
      agent.followup(message)
      await agent.whenIdle()
      row.totalMs = Math.round(performance.now() - current.start)
      const { saves, toggles } = current
      current = undefined
      clearTimeout(timer)
      const attempts = spec.task === 'settings' ? Number(toggles > 0) : saves
      const mistakes = spec.task === 'settings' ? Math.max(0, toggles - 3) : Math.max(0, saves - 1)
      await delay(450)
      const tree = spec.task === 'settings' ? await program('inspect((await w.getAccessibilityTree()).split("\\n").filter(r=>r.includes("AXCheckBox")).join("\\n"))') : ''
      let correct = verify(spec, app, tree)
      for (let i = 0; !correct && i < 6 && spec.task === 'bookmarks'; i++) {
        await delay(500)
        correct = verify(spec, app, tree)
      }
      Object.assign(row, score(row, { correct, attempts, mistakes }))
      console.log('TRIAL ' + JSON.stringify(row))
    } catch (e) {
      failure = e
    } finally {
      clearTimeout(timer)
      current = undefined
      const cleanup = await cleanupTrial({ owner, obs, app })
      app = observer = undefined
      if (cleanup.length) throw failure ? new AggregateError([failure, ...cleanup], failure.message) : cleanup[0]
    }
    if (failure) throw failure
  }
  async function main() {
    const mode = promptMode()
    console.log('ROUTE ' + JSON.stringify({ ...route, reasoningEffort: 'off', repetitions, suite: 'apps',
      workflow: mode === 'workflow', ...(mode === 'natural' ? { natural: true } : {}) }))
    const start = Number(process.env.FLOW_START_PAIR ?? 1)
    assert.ok(Number.isInteger(start) && start >= 1 && start <= repetitions)
    for (let i = start - 1; i < repetitions; i++) {
      for (const [j, task] of suites.apps.entries()) {
        const order = (i + j) % 2 ? ['flow', 'builtin'] : ['builtin', 'flow']
        for (const group of order) await trial(group, dataFor(task, i), i + 1)
      }
    }
  }
  setTimeout(() => main().then(() => process.exit(0), e => { console.error(e); process.exit(1) }), 700)
}
