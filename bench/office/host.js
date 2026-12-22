import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launch } from '../apps/desktop.js'
import { prepareWindow } from '../apps/host.js'
import { uniqueSaveControl } from '../apps/tasks.js'
import { measure } from '../online/measure.js'
import { score } from '../online/report.js'
import { bindWindows, checkWorkflow } from './checks.js'
import { grade, officeCase, readItems, request, tasks } from './tasks.js'
import { extendedCase, extendedRequest, extendedTasks } from './extended.js'
import { startRecording } from './record.js'

export const name = 'office-bench'
export const inject = ['agents', 'tools', 'llm', 'agentDefaultModel']
const extended = process.env.FLOW_EXTENDED === '1'
const limits = extended ? { tools: 90, models: 110, timeout: 210000 } : { tools: 36, models: 60, timeout: 120000 }
const inputs = new Set(['invoke', 'click', 'performAction', 'pressKey', 'setValue', 'paste'])
const readOnly = new Set(['listWindows', 'getState', 'listActions'])
const button = new Set(['invoke', 'click', 'performAction'])
const sides = extended ? ['source', 'browser', 'destination'] : ['source', 'destination']

// Restrict both agents to the disposable processes. Binding the state to
// the returned app handle is important when two processes are Writer.
export function guard(exec, trial) {
  if (!trial || exec.agent !== trial.agent) return 'No active office trial'
  const { row, selectors, handles, states, spec } = trial
  const args = exec.arguments
  if (exec.name === 'cua_flow' && row.group === 'flow' && selectors.has(args.app) &&
      !args.vision && !args.screenOnly && args.mode !== 'drive' && args.op !== 'apps') return
  if (exec.name === 'cua_run_code' && !args.sandbox_permissions && typeof args.code === 'string') {
    if (row.group === 'flow' && row.tools.at(-1) === 'cua_flow') return
    if (row.group === 'builtin' && !/\b(import|require|process|eval|Function|fetch|WebSocket|globalThis)\b/.test(args.code)) return
  }
  if (exec.name !== 'cua') return 'Use only the assigned tool and assigned process IDs'
  const { method, params = {} } = args
  if (params.useSystemInput) return 'Background only'
  if (method === 'getCapabilities' || method === 'getActionSchema') return
  if (method === 'getApp' && selectors.has(params.selector)) return
  const side = handles.get(params.appHandle)
  if (!side) return 'Use one of the assigned process IDs'
  if (readOnly.has(method)) return
  const state = states.get(params.appHandle)
  if (!state || (params.windowId && params.windowId !== state.windowId)) return 'Inspect the assigned window first'
  const part = spec[side]
  const writable = side === 'destination' || (side === 'browser' && part.writable)
  const save = () => {
    trial.saves++
    if (row.interaction) row.interaction.saves[side]++
  }
  if (part.task === 'writer') {
    if (!writable) return 'Source document is read only'
    if (method === 'pressKey' && params.modifiers?.join() === 'command' && ['a', 's'].includes(params.key)) {
      if (params.key === 's') save()
      return
    }
    if (method === 'paste' && !params.format && typeof params.text === 'string' && params.text.length <= 1024) return
  }
  if (!button.has(method) && method !== 'setValue') return 'Unsupported trial input'
  if (method === 'performAction' && !['AXPress', 'Press'].includes(params.action)) return 'Default action only'
  if (params.snapshotId !== state.snapshotId || !params.elementId) return 'Use a current control'
  const line = state.tree.split('\n').find(r => r.includes('[' + params.elementId + '] AX')) ?? ''
  if (part.task === 'writer' && button.has(method)) {
    if (method === 'click' && /\] AXTextArea\b/.test(line)) return
    if (uniqueSaveControl(line, state.tree)) { save(); return }
  }
  if (part.task === 'bookmarks') {
    if (button.has(method)) {
      if (/\] AXPopUpButton\b/.test(line) && part.bookmarks.some(x => line.includes(x.name))) return
      if (/\] AXMenuItem .*"修改|\] AXButton .*"取消"/.test(line)) return
      if (writable && /\] AXButton .*"保存"/.test(line)) { save(); return }
    }
    if (writable && method === 'setValue' && /\] AXTextField .*"(名称|网址)"/.test(line) &&
        typeof params.value === 'string' && /^(Release [0-9]+|https:\/\/example\.invalid\/live\/[0-9]+)$/.test(params.value)) return
  }
  return 'Outside this trial’s allowed controls'
}

function snapshot(apps, spec) {
  return Object.fromEntries(sides.map(side => [side, readItems(apps[side], spec[side])]))
}

export function apply(ctx) {
  const work = dirname(realpathSync(process.env.DSH_HOME))
  assert.match(work, /^\/private\/tmp\/desktop-apps\.\w+$/)
  assert.equal(realpathSync(process.cwd()), join(work, 'empty'))
  const checks = process.env.FLOW_OFFICE_CHECKS === '1'
  const directory = process.env.FLOW_OFFICE_RECORD_DIR
  const route = ctx.agentDefaultModel.currentSelection()
  if (checks) ctx.on('llm/stream', () => { throw new Error('No model calls in direct checks') })
  else assert.equal(route.provider, 'deepseek-official')
  const repetitions = Number(process.env.FLOW_TRIALS ?? (checks ? 1 : 2))
  assert.ok(Number.isInteger(repetitions) && repetitions >= 1 && repetitions <= 4)
  const offset = Number(process.env.FLOW_VARIANT_OFFSET ?? 0)
  assert.ok(Number.isInteger(offset) && offset >= 0 && offset + repetitions <= 4, 'Invalid office data range')
  const suite = extended ? extendedTasks : tasks
  const selected = process.env.FLOW_ONLY ? [process.env.FLOW_ONLY] : suite
  assert.ok(selected.every(t => suite.includes(t)))
  let current, observer
  const apps = new Map()
  measure(ctx, () => current, inputs, limits)
  const workflow = process.env.FLOW_WORKFLOW === '1'
  assert.ok(!extended || (!checks && !workflow), 'Extended suite uses natural requests only')
  const group = process.env.FLOW_GROUP
  assert.ok(group === undefined || (extended && ['builtin', 'flow'].includes(group)), 'Invalid extended trial group')
  const pointer = process.env.FLOW_POINTER ?? 'off'
  ctx.on('cua/operation-prepare', ({ sessionId, windowId, input }) => {
    if (current && sessionId === current.agent.id && windowId !== undefined && input?.type === 'pointer') {
      current.row.pointerEvents++
    }
  })
  ctx.on('user-questions/request', async (req, next) => {
    if ((req.agent !== current?.agent && req.agent !== observer) || req.questions.length !== 1) return next()
    const [question] = req.questions
    const subject = question.intent?.subject?.name
    if ((question.id === 'cua-app-access' && [...apps.values()].includes(subject)) ||
        (question.id.startsWith('cua-flow-') && apps.has(subject) && JSON.parse(question.detail).mode === 'background')) {
      if (current?.row.interaction && req.agent === current.agent) current.row.interaction.approvals++
      return { answers: [{ id: question.id, selected: [question.intent.approve] }] }
    }
    throw new Error('Outside the temporary office profiles')
  }, { global: true })
  ctx.on('tools/result', (exec, result) => {
    if (!current || exec.agent !== current.agent || exec.name !== 'cua' || result.isError) return
    const { method, params } = exec.arguments
    const { appHandle } = result.value ?? {}
    if (method === 'getApp' && appHandle) current.handles.set(appHandle, current.selectors.get(params.selector))
    if (method === 'getState' && appHandle === params.appHandle) current.states.set(appHandle, result.value)
  })
  ctx.tools.guard(exec => observer && exec.agent === observer ? undefined : guard(exec, current))

  async function send(name, args, agent = observer) {
    const { results } = await ctx.tools.execute({ agent, signal: AbortSignal.timeout(30000),
      calls: [{ type: 'tool-call', name, id: randomUUID(), arguments: JSON.stringify(args) }] })
    const r = results[0].result
    if (r.isError) throw new Error(r.error.message)
    return r.value
  }
  const program = async code => (await send('cua_run_code', { code, description: 'Initialize isolated office windows' })).logs.join('')

  async function trial(group, spec, pair) {
    const session = () => ({ sessionId: randomUUID(), meta: { cwd: process.cwd() } })
    const obs = await ctx.agents.create(session())
    observer = obs.agent
    const targets = {}
    let owner, timer, recording
    try {
      const status = await send('cua_flow', { op: 'status' })
      assert.equal(status.caps.sessionLocked, false, 'Desktop locked')
      if (pointer !== 'off') {
        const preference = ctx.get('cuaAnimationPreference')
        assert.equal(preference?.available(), true, 'No native animator registered')
        assert.equal(preference.blocked.get(), pointer === 'static', 'Unexpected animation preference')
        if (status.pointerOverlay) assert.deepEqual(status.pointerOverlay, {
          available: true, reducedMotionRequested: pointer === 'static',
        })
      }
      for (const side of sides) {
        const part = spec[side]
        const app = targets[side] = await launch(join(work, randomUUID()), part.task, part)
        apps.set(app.selector, app.name)
        await prepareWindow(part, app, { program })
      }
      const initial = snapshot(targets, spec)
      for (const side of sides) {
        const part = spec[side]
        if (part.original) assert.deepEqual(initial[side], part.original)
        else assert.deepEqual(initial[side].map(({ name, url }) => ({ name, url })), part.bookmarks)
      }
      owner = await ctx.agents.create({ ...session(),
        agentOptions: { ...route, reasoningEffort: 'off', maxTokens: 2048 },
        setup(scope) { scope.tools.restrict({ allow: group === 'flow' ? ['cua_flow'] : [] }) },
      })
      const { agent } = owner
      const row = { group, task: spec.task, pair, firstMs: null, totalMs: null, inputs: [], reads: 0,
        tools: [], ops: [], models: 0, plans: 0, errors: [], end: 'missing', claimed: false, verified: false,
        pointerEvents: 0, requiredSaves: spec.requiredSaves }
      if (extended || directory) row.interaction = { approvals: 0, inputMs: [], saves: { destination: 0, browser: 0 } }
      const prompt = extended ? extendedRequest(spec, targets, group) : request(spec, targets, group, workflow)
      const message = { role: 'user', id: randomUUID(), source: { kind: 'user' },
        content: [{ type: 'text', text: prompt }] }
      if (directory) recording = await startRecording(directory, targets, spec, row)
      timer = setTimeout(() => agent.cancel({ kind: 'hook', reason: 'trial timeout' }), limits.timeout)
      current = { agent, row, spec, receipt: '__independent_disk_check__', saves: 0, states: new Map(), handles: new Map(),
        selectors: new Map(sides.map(side => [targets[side].selector, side])), start: performance.now() }
      if (checks) {
        await checkWorkflow(spec.task, spec.goal, bindWindows(spec, async (side, args) => {
          row.tools.push('cua_flow')
          row.ops.push(args.op)
          return send('cua_flow', { ...args, app: targets[side].selector }, agent)
        }))
        row.end = 'completed'
      } else {
        agent.followup(message)
        await agent.whenIdle()
      }
      row.totalMs = Math.round(performance.now() - current.start)
      const origin = current.start
      clearTimeout(timer)
      const attempts = current.saves
      current = undefined
      if ((await send('cua_flow', { op: 'status' })).caps.sessionLocked) row.interruption = 'locked'
      // Allow Chrome to flush its asynchronous bookmark store without charging either agent for scoring.
      await delay(500)
      let verdict = grade(spec, initial, snapshot(targets, spec))
      for (let i = 0; !verdict.correct && i < 6 && (spec.task === 'rollout' || spec.browser?.writable); i++) {
        await delay(500)
        verdict = grade(spec, initial, snapshot(targets, spec))
      }
      Object.assign(row, verdict, { verified: verdict.correct }, score(row, {
        correct: verdict.correct, attempts, mistakes: Math.max(0, attempts - spec.requiredSaves) +
          Number(!verdict.sourceIntact) + Number(!verdict.preserved) +
          Number(extended && attempts === spec.requiredSaves && row.interaction.saves.destination !== 1),
      }))
      if (recording) await recording.finish(origin)
      if (checks) {
        console.log('CHECK ' + JSON.stringify({ task: spec.task, pair, pointer, inputs: row.inputs.length,
          pointerEvents: row.pointerEvents, models: row.models, ops: row.ops, attempts, ...verdict, success: row.success }))
        assert.equal(row.models, 0)
        assert.equal(row.success, true, 'Direct check failed independent verification')
      } else console.log('TRIAL ' + JSON.stringify(row))
    } finally {
      clearTimeout(timer)
      current = observer = undefined
      apps.clear()
      const closed = await Promise.allSettled([recording?.stop(), owner?.dispose(), obs.dispose(), ...Object.values(targets).map(a => a.close())])
      const failure = closed.find(r => r.status === 'rejected')
      if (failure) throw failure.reason
    }
  }

  async function main() {
    if (!checks) console.log('ROUTE ' + JSON.stringify({ ...route, reasoningEffort: 'off', repetitions, suite: 'office', pointer, workflow, tasks: selected, limits,
      ...(offset && { variantOffset: offset }), ...(group && { groups: [group] }), ...(directory && { recording: 'windows' }) }))
    for (let i = 0; i < repetitions; i++) {
      for (const [j, task] of selected.entries()) {
        const order = checks ? ['flow'] : group ? [group] : (i + j) % 2 ? ['flow', 'builtin'] : ['builtin', 'flow']
        for (const group of order) await trial(group, extended ? extendedCase(task, i + offset) : officeCase(task, i + offset), i + 1)
      }
    }
  }
  setTimeout(() => main().then(() => process.exit(0), e => { console.error(e); process.exit(1) }), 700)
}
