// For DSH program presets. Always resolve bindings from the active run_code call.
import { connect } from './connection.js'
import { Mission } from './mission.js'
import { inputGuidance, metrics, report, run, validate } from './run.js'
import { compile } from '../planner/workflow.js'
import { Snapshot } from './snapshot.js'
import { checkRename, parseTable, renameIndex } from '../observation/table.js'

export function connectFlow(getTools, plan) {
  const handles = new Map()
  const snapshot = new Snapshot()
  const guard = { key: null }
  const history = []
  let renames
  let current
  const driver = {
    transport: 'ptc', snapshot, guard,
    async call(method, params, signal) {
      signal.throwIfAborted()
      const mission = driver.mission
      const token = mission?.before(method, params)
      // A host call may not accept cancellation. Race it with this attempt's
      // signal so stop/steer releases the flow; a late reply is handled by
      // Promise.race but never updates the ledger or reaches a newer attempt.
      let release
      const stopped = new Promise((_, reject) => {
        const abort = () => reject(signal.reason ?? Object.assign(new Error('Computer use stopped'), { name: 'AbortError' }))
        if (signal.aborted) return abort()
        signal.addEventListener('abort', abort, { once: true })
        release = () => signal.removeEventListener('abort', abort)
      })
      stopped.catch(() => {})
      let result
      try {
        result = await Promise.race([Promise.resolve().then(() => getTools().cua({ method, params })), stopped])
      } catch (error) {
        // A provider error arriving after steering still belongs to the old
        // attempt. Report the abort reason so the active new goal re-plans;
        // genuine errors on a live signal are left untouched.
        const failure = signal.aborted ? (signal.reason ?? error) : error
        mission?.after(token, undefined, failure)
        throw failure
      } finally {
        release?.()
      }
      mission?.after(token, result)
      signal.throwIfAborted()
      return result
    },
    async connect({ op, app, windowId, query }, signal, stats) {
      const target = await connect({ op, app, windowId, query, retained: handles.get(app) }, (method, params) => {
        stats.calls++
        return driver.call(method, params, signal)
      })
      if (target.appHandle) handles.set(app, target.appHandle)
      return target
    },
    async approve(detail, signal) {
      const ask = getTools().ask_user_question
      if (!ask) return false
      // The host question API has no cancellation verb. Detach the wait on
      // abort so stop releases the single-flight slot immediately; a late
      // answer is consumed only by this aborted call and can never dispatch.
      const question = Promise.resolve().then(() => ask({ questions: [{ id: 'flow-review',
        question: 'Allow this desktop operation once? ' + JSON.stringify(detail),
        options: [{ label: 'Deny' }, { label: 'Allow once' }] }] }))
      question.catch(() => {})
      let release
      const stopped = new Promise((_, reject) => {
        const abort = () => reject(signal.reason ?? Object.assign(new Error('Computer use stopped'), { name: 'AbortError' }))
        if (signal.aborted) return abort()
        signal.addEventListener('abort', abort, { once: true })
        release = () => signal.removeEventListener('abort', abort)
      })
      let answers
      try {
        ({ answers } = await Promise.race([question, stopped]))
      } finally {
        release?.()
      }
      signal.throwIfAborted()
      const row = answers?.find(r => r.id === 'flow-review')
      return !row?.custom?.trim() && row?.selected?.length === 1 && row.selected[0] === 'Allow once'
    },
    plan: plan ?? (() => { throw new Error('For model planning use the standard preset or supply a chunk source') }),
  }
  async function flow(input, options) {
    const request = input
    let args = compile(request)
    validate(args)
    checkRename(renames, request)
    if (args.op === 'history') return { runs: structuredClone(history) }
    if (args.op === 'stop') {
      if (!current) return { stopping: false }
      current.mission?.cancel()
      current.controller.abort(Object.assign(new Error('Computer use stopped'), { code: 'MISSION_TERMINAL' }))
      return { stopping: true }
    }
    if (current) throw new Error('Another operation is running')
    const external = options instanceof AbortSignal ? options : options?.signal
    if (external !== undefined && !(external instanceof AbortSignal)) throw new TypeError('flow signal must be an AbortSignal')
    const entry = { controller: new AbortController() }
    current = entry
    const stats = metrics()
    const started = performance.now()
    let terminal = 'failed'
    let resultStatus
    let failure
    let runSignal
    let mission
    try {
      mission = new Mission(args.op === 'task' ? args.goal : args.op,
        { kind: args.op === 'task' ? 'task' : 'operation' })
      entry.mission = mission
      driver.mission = mission
      let result
      // A steering instruction invalidates the old goal before aborting its
      // runner. Only the task operation is re-planned. The new attempt gets
      // the retained ledger and fresh observations, never the old action plan,
      // old success literal, old frame, or cached screenshot.
      for (;;) {
        entry.controller = new AbortController()
        runSignal = AbortSignal.any([entry.controller.signal, ...(external ? [external] : []), AbortSignal.timeout(120000)])
        try {
          result = await run({ ...args, ...(mission.kind === 'task' && { goal: mission.goal }) },
            driver, runSignal, stats)
          break
        } catch (error) {
          if (mission.status !== 'active' || error.code !== 'MISSION_STALE') throw error
          args = { ...args, goal: mission.goal, frame: undefined, reuseMs: undefined, until: undefined, query: undefined }
        }
      }
      if (args.op === 'observe' && (result.table || result.columns)) {
        renames = renameIndex(result.table ?? parseTable(result.paragraphs))
      }
      stats.totalMs = performance.now() - started
      result = { ...result, metrics: report(stats) }
      terminal = 'succeeded'
      resultStatus = result.status ?? 'ok'
      return result
    } catch (error) {
      if (stats.attempted && !runSignal?.aborted) {
        const cause = error
        error = new Error(`${cause.message}${inputGuidance(stats)}`, { cause })
        Object.assign(error, { code: cause.code, attempted: stats.attempted, dispatched: stats.dispatched })
      }
      failure = error
      if (mission?.status === 'active') mission.fail(error, { aborted: !!runSignal?.aborted })
      terminal = runSignal?.aborted ? 'cancelled' : 'failed'
      stats.totalMs = performance.now() - started
      if (!current || current === entry) {
        snapshot.clear()
        if (runSignal?.aborted || /STALE_APP|APP_ACCESS|UNKNOWN_TOOL|NATIVE_|CONNECTION/.test(error.message)) handles.clear()
      }
      throw error
    } finally {
      const record = { op: args.op, status: terminal, ...report(stats) }
      if (terminal === 'succeeded') record.resultStatus = resultStatus
      else record.error = failure?.message ?? String(failure)
      try {
        history.push(record)
        if (history.length > 20) history.shift()
      } catch (historyError) {
        if (!failure) throw historyError
      }
      if (driver.mission === mission) driver.mission = undefined
      if (current === entry) current = undefined
    }
  }

  // The instruction is a whole new objective for the same bound target. It
  // takes effect at the next safe planning boundary; an input already handed
  // to the transport is never replayed under the new version.
  flow.steer = function (goal) {
    const entry = current
    if (!entry?.mission || entry.mission.status !== 'active') {
      const error = new Error('No active task to steer; late instruction ignored')
      error.code = 'MISSION_TERMINAL'
      throw error
    }
    if (entry.mission.kind !== 'task') {
      const error = new Error('Only an active task can be steered')
      error.code = 'MISSION_NOT_STEERABLE'
      throw error
    }
    const mission = entry.mission.steer(goal)
    const error = Object.assign(new Error('Superseded by a new task goal'), { code: 'MISSION_STALE' })
    entry.controller.abort(error)
    return { steering: true, mission }
  }

  flow.stop = function () {
    const entry = current
    if (!entry) return { stopping: false }
    entry.mission?.cancel()
    current = undefined
    entry.controller.abort(Object.assign(new Error('Computer use stopped'), { code: 'MISSION_TERMINAL' }))
    return { stopping: true, mission: entry.mission?.snapshot() }
  }

  // The consumer controls the pace. No queue, polling worker or retained
  // images remain when the loop exits. Recheck the exact target on each watch.
  flow.frames = async function* (target, { durationMs = 5000, maxFrames = 12 } = {}) {
    if (!target || Object.keys(target).some(k => !['app', 'windowId', 'vision', 'screenOnly', 'query'].includes(k))) {
      throw new Error('Expected a read-only frame target')
    }
    if (!Number.isInteger(durationMs) || durationMs < 1 || durationMs > 15000 ||
        !Number.isInteger(maxFrames) || maxFrames < 1 || maxFrames > 60) throw new Error('Invalid frame limits')
    const deadline = performance.now() + durationMs
    const request = { ...target, op: 'observe' }
    for (let i = 0; i < maxFrames; i++) {
      const remaining = Math.ceil(deadline - performance.now())
      if (remaining < 1) return
      if (i) request.timeoutMs = remaining
      const next = await flow(request)
      if (next.status === 'timeout') return
      if (!next.frame || !next.windowId) throw new Error('Choose exactly one window before streaming')
      Object.assign(request, { op: 'watch', windowId: next.windowId, frame: next.frame })
      yield next
    }
  }
  return flow
}
