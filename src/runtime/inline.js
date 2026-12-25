// Runs inside a cua_run_code program. A complete, approval-free act plan keeps
// the same engine and verification rules without paying a host round trip for
// every label, field and observation.
import { parsePlan } from '../planner/commands.js'
import { connect } from './connection.js'
import { metrics, run } from './run.js'
import { compact } from './single.js'
import { costly, summarize, treeLimits } from '../observation/surface.js'

const safe = new Set(['find', 'menu', 'fill', 'check', 'uncheck', 'save', 'wait', 'expect', 'done', 'refresh'])
const check = value => typeof value === 'string' && costly.test(value)

export function inlineEligible(args) {
  if (args?.op !== 'act' || args.mode !== 'background' || !args.windowId ||
      args.vision || args.screenOnly || args.query) return false
  let steps
  try { steps = parsePlan(args.plan) } catch { return false }
  return steps.every(step => safe.has(step.op) && step.receipt === undefined) &&
    !steps.some(step => [step.name, step.text, step.key].some(check))
}

export async function inline({ args, retained, guard }, cua) {
  if (!inlineEligible(args)) throw new Error('Invalid inline operation')
  const stats = metrics()
  const review = new Error('Host review required')
  let snapshot, observed, appHandle
  const call = async (method, params) => {
    const value = await cua({ method, params })
    if (method === 'getState') observed = value
    return value
  }
  const driver = {
    guard,
    transport: 'cua_run_code',
    deferEdits: true,
    call,
    async connect(request, signal, state) {
      const observation = { ...request, retained }
      observation.read = request.mode === 'guide' ? { ...treeLimits, details: true } : treeLimits
      const target = await connect(observation, async (method, params) => {
        state.calls++
        return call(method, params)
      })
      appHandle = target.appHandle
      if (target.first) state.observeMs += target.readMs
      return target
    },
    approve() { throw review },
    snapshot: {
      take() {},
      put(_, view) {
        if (!view.incomplete && !view.secureFocus && view.tree.length <= 12000) snapshot = compact(view)
      },
    },
  }
  try {
    const started = performance.timeOrigin + performance.now()
    const result = await run(args, driver, AbortSignal.timeout(120000), stats)
    return { result, snapshot, started, guard, appHandle }
  } catch (error) {
    if (error === review && !stats.dispatched) {
      return { review: true, frame: observed ? summarize(observed).frame : undefined, stats }
    }
    return { error: error.message, stats, guard }
  }
}
