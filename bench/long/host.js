import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { measure } from '../online/measure.js'
import { score } from '../online/report.js'
import { connectTarget, listPages } from './cdp.js'
import { launchBrowser } from './desktop.js'
import { direction, prepareRecording } from './record.js'
import { dataFor, defaultLongTasks, judge, longTasks, readState, request } from './tasks.js'

export const name = 'long-bench'
export const inject = ['agents', 'tools', 'llm', 'agentDefaultModel']
const inputs = new Set(['invoke', 'click', 'pressKey', 'setValue', 'paste', 'typeText', 'selectText', 'scroll', 'drag', 'mouseMove', 'performAction'])
const readOnly = new Set(['getCapabilities', 'listApps', 'findApps', 'listWindows', 'getState', 'listActions', 'getActionSchema', 'screenshot'])

export function guardExecution(exec, { current, observer, app }) {
  if (exec.agent === observer && observer) return
  if (!current || exec.agent !== current.agent) return 'No active trial'
  const args = exec.arguments
  const { row, state } = current
  if (exec.name === 'cua_flow' && row.group === 'flow') {
    if (['status', 'apps', 'history', 'stop'].includes(args.op)) return
    if (args.app === app.selector && args.mode !== 'drive') return
    return 'Use cua_flow with the assigned app selector and background mode'
  }
  if (exec.name === 'cua_run_code' && !args.sandbox_permissions && typeof args.code === 'string') {
    if (row.group === 'flow' && row.tools.at(-1) === 'cua_flow') return
    if (row.group === 'builtin' && !/\b(import|require|process|eval|Function|fetch|WebSocket|globalThis|XMLHttpRequest)\b/.test(args.code)) return
    return 'Only the assigned computer-use tool is available'
  }
  if (exec.name !== 'cua') return 'Only the assigned computer-use tool is available'
  const { method, params } = args
  if (params.useSystemInput) return 'Background only'
  if (current.spec?.record && (method === 'listApps' || method === 'findApps')) return 'Assigned window only'
  if (readOnly.has(method)) return
  if (method === 'getApp' && params.selector === app.selector) return
  if (!state || params.appHandle !== state.appHandle) return 'Read the assigned window before input'
  if (params.snapshotId && params.snapshotId !== state.snapshotId) return 'Only approved controls from the current tree'
  if (current.spec?.record && (method !== 'pressKey' || !direction(params))) return 'Unmodified arrow keys only'
  if (inputs.has(method)) return
  return 'Unsupported desktop method for this task'
}

export function apply(ctx) {
  const work = dirname(realpathSync(process.env.DSH_HOME))
  assert.match(work, /^\/private\/tmp\/desktop-long\.\w+$/)
  assert.equal(realpathSync(process.cwd()), join(work, 'empty'))
  const route = ctx.agentDefaultModel.currentSelection()
  assert.equal(route.provider, 'deepseek-official')
  const repetitions = Number(process.env.FLOW_TRIALS ?? 1)
  assert.ok(Number.isInteger(repetitions) && repetitions >= 1 && repetitions <= 6)
  const timeout = Number(process.env.FLOW_TIMEOUT ?? 180000)
  assert.ok(Number.isInteger(timeout) && timeout >= 30000 && timeout <= 1800000)
  const groupFilter = process.env.FLOW_GROUP
  const directory = process.env.FLOW_RECORD_DIR
  if (directory) assert.ok(process.env.FLOW_ONLY === 'game2048' && timeout <= 180000, 'Recording supports short games only')
  assert.ok(!groupFilter || ['builtin', 'flow'].includes(groupFilter), 'FLOW_GROUP must be builtin or flow')
  let current, observer, app
  measure(ctx, () => current, inputs, { tools: Number(process.env.FLOW_TOOLS ?? 80), models: Number(process.env.FLOW_MODELS ?? 120) })
  ctx.on('user-questions/request', async (req, next) => {
    if (!app || (req.agent !== current?.agent && req.agent !== observer) || req.questions.length !== 1) return next()
    const [q] = req.questions
    const target = q.intent?.subject?.name
    if ((q.id === 'cua-app-access' && target === app.name) ||
        (q.id.startsWith('cua-flow-') && target === app.selector && JSON.parse(q.detail).mode !== 'drive')) {
      return { answers: [{ id: q.id, selected: [q.intent.approve] }] }
    }
    throw new Error('Unexpected authorization request')
  }, { global: true })
  ctx.on('tools/result', (exec, result) => {
    if (current?.recording && exec.agent === current.agent && exec.name === 'cua' &&
        exec.arguments.method === 'pressKey' && !result.isError && result.value?.dispatched === true) {
      current.recording.press(exec.arguments.params)
    }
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
    return (await send('cua_run_code', { code, description: 'Prepare or verify the temporary browser window' })).logs.join('')
  }

  async function inspectPages(spec) {
    const targets = await listPages(app.port)
    const states = []
    for (const target of targets) {
      try {
        const page = await connectTarget(target)
        try { states.push(await readState(page, spec)) } finally { page.close() }
      } catch {}
    }
    let best, verdict
    for (const state of states) {
      const result = judge(spec, state)
      if (!best || result.correct) { best = state; verdict = result }
      if (result.correct) break
    }
    return { state: best, verdict: verdict ?? judge(spec, best) }
  }

  async function waitUnlocked() {
    const deadline = performance.now() + 120000
    let lastError
    while (performance.now() < deadline) {
      try {
        const status = await send('cua_flow', { op: 'status' })
        if (status.caps?.sessionLocked === false) return
        lastError = new Error('Desktop is locked')
      } catch (error) {
        lastError = error
        console.log('UNLOCK ' + error.message)
        if (!/locked|unlocked|SESSION_LOCKED/i.test(error.message)) throw error
      }
      await delay(1000)
    }
    throw lastError ?? new Error('Desktop stayed locked')
  }

  async function trial(group, spec, pair) {
    const obs = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd: process.cwd() } })
    observer = obs.agent
    let owner, timer, progress, failure, recording
    try {
      await waitUnlocked()
      if (directory) {
        spec = { ...spec, record: true, goal: spec.goal + '全程只按方向键，不要重开、滚动或点击。' }
      }
      app = await launchBrowser(join(work, randomUUID()), spec)
      await program('var a=await cua.getApp(' + JSON.stringify(app.selector) + ');' +
        'try{inspect(String(await a.activate()))}catch(e){inspect(String(e))}')
      await delay(600)
      const before = await readState(app.cdp, spec)
      owner = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd: process.cwd() },
        agentOptions: { ...route, reasoningEffort: 'off', maxTokens: 2048 },
        setup(scope) { scope.tools.restrict({ allow: group === 'flow' ? ['cua_flow'] : [] }) },
      })
      const { agent } = owner
      const row = { group, task: spec.task, pair, firstMs: null, totalMs: null, inputs: [], reads: 0,
        tools: [], ops: [], models: 0, plans: 0, errors: [], end: 'missing', claimed: false, verified: false }
      const message = { role: 'user', id: randomUUID(), source: { kind: 'user' },
        content: [{ type: 'text', text: request(spec, app, group) }] }
      if (directory) recording = await prepareRecording(app.cdp, join(directory, group + '-' + pair))
      timer = setTimeout(() => agent.cancel({ kind: 'hook', reason: 'trial timeout' }), timeout)
      current = { agent, row, task: spec.task, receipt: '__long_receipt_absent__', spec, recording, start: performance.now() }
      recording?.begin(current.start)
      progress = setInterval(async () => {
        if (!current || current.agent !== agent || !app) return
        try {
          const state = await readState(app.cdp, spec)
          console.log('PROGRESS ' + JSON.stringify({ group, task: spec.task, pair,
            elapsedMs: Math.round(performance.now() - current.start), score: state?.score ?? null }))
        } catch {}
      }, 15000)
      progress.unref?.()
      agent.followup(message)
      await agent.whenIdle()
      row.totalMs = Math.round(performance.now() - current.start)
      current = undefined
      clearTimeout(timer)
      await delay(700)
      const { state, verdict } = await inspectPages(spec)
      row.evidence = verdict
      row.verified = verdict.correct
      Object.assign(row, score(row, { correct: verdict.correct, attempts: verdict.correct ? 1 : 0, mistakes: 0 }))
      if (state?.score !== undefined) row.score = state.score
      if (before?.score !== undefined) row.startScore = before.score
      if (recording) row.recording = await recording.finish(row, spec.target)
      console.log('TRIAL ' + JSON.stringify(row))
    } catch (e) {
      failure = e
    } finally {
      clearTimeout(timer)
      clearInterval(progress)
      current = undefined
      const cleanup = []
      try { await recording?.stop() } catch (e) { cleanup.push(e) }
      try { await owner?.dispose() } catch (e) { cleanup.push(e) }
      try { await obs?.dispose() } catch (e) { cleanup.push(e) }
      try { await app?.close() } catch (e) { cleanup.push(e) }
      app = observer = undefined
      if (cleanup.length) throw failure ? new AggregateError([failure, ...cleanup], failure.message) : cleanup[0]
    }
    if (failure) throw failure
  }

  async function main() {
    const only = process.env.FLOW_ONLY
    const tasks = only ? longTasks.filter(task => task === only) : defaultLongTasks
    assert.ok(tasks.length, 'Unknown FLOW_ONLY task')
    const groups = groupFilter ? [groupFilter] : ['builtin', 'flow']
    console.log('ROUTE ' + JSON.stringify({ ...route, reasoningEffort: 'off', repetitions, suite: 'long',
      tasks, timeout, natural: true, ...(directory && { recording: 'board-only' }), ...(groupFilter ? { groups } : {}) }))
    const start = Number(process.env.FLOW_START_PAIR ?? 1)
    assert.ok(Number.isInteger(start) && start >= 1 && start <= repetitions)
    for (let i = start - 1; i < repetitions; i++) {
      for (const [j, task] of tasks.entries()) {
        const order = groupFilter ? groups : (i + j) % 2 ? ['flow', 'builtin'] : ['builtin', 'flow']
        for (const group of order) await trial(group, dataFor(task, i), i + 1)
      }
    }
  }
  setTimeout(() => main().then(() => process.exit(0), e => { console.error(e); process.exit(1) }), 700)
}
