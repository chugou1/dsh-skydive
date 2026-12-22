// For DSH program presets. Always resolve bindings from the active run_code call.
import { connect } from './connection.js'
import { metrics, report, run, validate } from './run.js'
import { compile } from './workflow.js'
import { Snapshot } from './snapshot.js'
import { checkRename, parseTable, renameIndex } from './table.js'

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
      const result = await getTools().cua({ method, params })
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
      const { answers } = await ask({ questions: [{ id: 'flow-review',
        question: 'Allow this desktop operation once? ' + JSON.stringify(detail),
        options: [{ label: 'Deny' }, { label: 'Allow once' }] }] })
      signal.throwIfAborted()
      const row = answers?.find(r => r.id === 'flow-review')
      return !row?.custom?.trim() && row?.selected?.length === 1 && row.selected[0] === 'Allow once'
    },
    plan: plan ?? (() => { throw new Error('For model planning use the standard preset or supply a chunk source') }),
  }
  async function flow(input, options) {
    const request = input
    const args = compile(request)
    validate(args)
    checkRename(renames, request)
    if (args.op === 'history') return { runs: structuredClone(history) }
    if (args.op === 'stop') {
      current?.abort()
      return { stopping: !!current }
    }
    if (current) throw new Error('Another operation is running')
    const external = options instanceof AbortSignal ? options : options?.signal
    if (external !== undefined && !(external instanceof AbortSignal)) throw new TypeError('flow signal must be an AbortSignal')
    current = new AbortController()
    const stats = metrics()
    const started = performance.now()
    let terminal = 'failed'
    let resultStatus
    let failure
    let runSignal
    try {
      runSignal = AbortSignal.any([current.signal, ...(external ? [external] : []), AbortSignal.timeout(120000)])
      const result = await run(args, driver, runSignal, stats)
      if (args.op === 'observe' && (result.table || result.columns)) {
        renames = renameIndex(result.table ?? parseTable(result.paragraphs))
      }
      terminal = 'succeeded'
      resultStatus = result.status ?? 'ok'
      return result
    } catch (error) {
      failure = error
      terminal = runSignal?.aborted ? 'cancelled' : 'failed'
      stats.totalMs = performance.now() - started
      snapshot.clear()
      if (runSignal?.aborted || /STALE_APP|APP_ACCESS|UNKNOWN_TOOL|NATIVE_|CONNECTION/.test(error.message)) handles.clear()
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
      current = undefined
    }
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
