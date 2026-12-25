import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { isEnd, limits, parsePlan, shortcut } from '../planner/commands.js'
import { connect } from './connection.js'
import { describe, dialogClosed, hasListItem, locate, menuCommand, postcondition, readField, rebind } from '../observation/controls.js'
import { replaceLines, visibleParagraphs } from '../observation/paragraphs.js'
import { decode } from './stream.js'
import { formGoal } from '../planner/workflow.js'
import { evaluateTable, parseTable, validateTable } from '../observation/table.js'
import { contains, publicFrame, resolve, satisfies, Surface } from '../observation/surface.js'

const now = () => performance.now()
const modes = ['preview', 'guide', 'background', 'drive']
const operations = ['status', 'apps', 'windows', 'observe', 'watch', 'act', 'task', 'stop', 'history']
const options = ['op', 'app', 'windowId', 'mode', 'plan', 'goal', 'until', 'frame', 'query', 'vision', 'screenOnly', 'rounds', 'timeoutMs', 'reuseMs', 'table']
const triggers = new Set(['find', 'invoke', 'click', 'menu', 'save'])
const passive = new Set(['done', 'refresh', 'wait', 'expect', 'show'])

// An edit followed by a submit action (including a trailing done, wait or
// refresh) must be confirmed by text outside editable controls. Planner steps
// are not known up front, so any final receipt for a planner task needs the
// same independent evidence. A lone typed value may still confirm itself.
function submits(steps) {
  if (!steps) return true
  const actions = steps.filter(step => !passive.has(step.op))
  const last = actions.at(-1)
  if (!last) return false
  if (last.op === 'key') {
    if (['return', 'enter'].includes(last.key)) return true
    if (last.mods?.includes('command') && ['s', 'return', 'enter'].includes(last.key)) return true
  }
  return actions.length > 1 && triggers.has(last.op)
}

export function validate(args) {
  if (!args || !operations.includes(args.op) || Object.keys(args).some(k => !options.includes(k))) {
    throw new Error('Invalid operation or unknown parameter. Use op=status|apps|windows|observe|watch|act|task|history|stop')
  }
  for (const key of ['app', 'windowId', 'goal', 'until', 'frame', 'query']) {
    const value = args[key]
    if (value !== undefined && (typeof value !== 'string' || !value.trim() || value.length > 2048 || value.includes('\0'))) {
      throw new Error('Invalid ' + key)
    }
  }
  if (!['status', 'stop', 'history', 'apps'].includes(args.op) && !args.app) throw new Error('An app is required')
  if (args.mode !== undefined && !modes.includes(args.mode)) throw new Error('Invalid mode')
  if (args.vision !== undefined && typeof args.vision !== 'boolean') throw new Error('Invalid vision flag')
  if (args.screenOnly !== undefined && typeof args.screenOnly !== 'boolean') throw new Error('Invalid screenOnly flag')
  if (args.screenOnly && (args.until || args.query)) throw new Error('Screen-only observations cannot match AX text')
  if (args.table !== undefined) {
    if (args.op !== 'observe' || args.query || args.screenOnly || args.vision) throw new Error('Use table only on an unfiltered AX observation')
    validateTable(args.table)
  }
  for (const [key, max] of [['reuseMs', 500], ['rounds', 12], ['timeoutMs', 15000]]) {
    if (args[key] !== undefined && (!Number.isInteger(args[key]) || args[key] < 1 || args[key] > max)) {
      throw new Error('Expected ' + key + ' in 1..' + max)
    }
  }
  if ((args.op === 'task') !== (args.goal !== undefined)) throw new Error('Only task requires goal')
  if ((args.op === 'act') !== (args.plan !== undefined)) throw new Error('act requires plan. For task omit plan and use goal.')
  if (args.op === 'act' && parsePlan(args.plan).some(step => step.receipt !== undefined) &&
      (args.until || args.mode === 'drive' || args.screenOnly)) throw new Error('Use per-item receipts and background mode for dialogs')
  if ((args.rounds ?? 1) > 1 && args.op !== 'task') throw new Error('Multiple rounds require a task')
}

export function metrics() {
  return { calls: 0, reads: 0, reused: 0, unchanged: 0, attempted: 0, dispatched: 0, rounds: 0,
    firstInputMs: null, observeMs: 0, modelWaitMs: 0, approvalMs: 0, inputMs: 0, totalMs: 0 }
}

export function report(stats) {
  return Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, v === null ? null : Math.round(v * 100) / 100]))
}

// A failure after an attempted input is not equivalent to a failure before it:
// the provider may have delivered the input before the error was observed.
export function inputGuidance(stats) {
  const attempted = stats?.attempted ?? 0
  const dispatched = stats?.dispatched ?? 0
  if (!attempted) return ''
  const parts = []
  if (dispatched) parts.push(`${dispatched} acknowledged inputs`)
  const unconfirmed = attempted - dispatched
  if (unconfirmed) parts.push(`${unconfirmed} unacknowledged attempt${unconfirmed === 1 ? '' : 's'}`)
  const next = unconfirmed
    ? ' An unacknowledged attempt may still have been delivered. Call observe on the same target to read the current state before deciding whether to retry; never replay acknowledged inputs.'
    : ' Call observe on the same target before retrying; never replay acknowledged inputs.'
  return ` (${parts.join('; ')}.${next})`
}

async function* planSteps(driver, request, signal, stats) {
  const cancel = new AbortController()
  const combined = AbortSignal.any([signal, cancel.signal])
  let started = now()
  try {
    const chunks = driver.plan(request, combined)
    for await (const step of decode(chunks, combined)) {
      stats.modelWaitMs += now() - started
      yield step
      started = now()
    }
    stats.modelWaitMs += now() - started
  } finally {
    cancel.abort()
  }
}

export async function run(args, driver, signal, stats = metrics()) {
  const start = now()
  const trace = []
  const mission = driver.mission
  const missionVersion = mission?.version
  const call = async (method, params = {}) => {
    signal.throwIfAborted()
    stats.calls++
    const result = await driver.call(method, params, signal)
    signal.throwIfAborted()
    return result
  }
  const approve = async detail => {
    const before = now()
    const version = missionVersion
    if (mission) mission.requestApproval(version, detail)
    const ok = await driver.approve(mission ? mission.review(detail) : detail, signal)
    stats.approvalMs += now() - before
    signal.throwIfAborted()
    if (!ok) throw new Error('Approval denied or unavailable')
    if (mission) mission.grant(version, detail)
  }
  const finish = result => {
    stats.totalMs = now() - start
    if (mission && mission.version !== missionVersion) {
      const error = new Error('The task goal has changed; discard this old result')
      error.code = 'MISSION_STALE'
      throw error
    }
    if (mission?.status === 'active') mission.finish(result.status, {
      frame: result.frame, kind: mission.kind === 'task' ? 'task-goal' : 'operation-goal',
    })
    return { ...result, trace, metrics: report(stats),
      ...(mission?.kind === 'task' && { mission: mission.snapshot() }) }
  }
  validate(args)
  const target = driver.connect ? await driver.connect(args, signal, stats) : await connect(args, call)
  signal.throwIfAborted()
  if (args.op === 'status') return finish({ caps: target.caps, transport: driver.transport })
  if (args.op === 'apps') return finish({ apps: target.apps })
  if (target.windows) return finish({ windows: target.windows, status: args.op === 'windows' ? 'listed' : 'select-window' })
  const { windowId } = target
  mission?.bind(target)
  const surface = new Surface(call, target, signal, stats, args)
  // An explicit windowId is a selection, not proof that the target is still
  // in front. CUA's raw activate request has no windowId field: use the
  // targeted show request for multi-window targets and verify the result.
  const activateTarget = async () => {
    const windows = await call('listWindows', { appHandle: target.appHandle })
    const here = windows.find(window => window.windowId === windowId)
    if (!here) {
      throw new Error(`Window ${windowId} no longer belongs to the target application. Choose a current windowId from windows: ${windows.map(window => window.windowId).join(', ') || '(none)'}`)
    }
    const visible = windows.filter(window => window.isOnScreen)
    if (visible.length === 1 && visible[0].windowId === windowId) {
      stats.attempted++
      const response = await call('activate', { appHandle: target.appHandle })
      if (response?.dispatched === true) stats.dispatched++
      return response
    }
    if (!target.caps.methods.includes('show')) throw new Error('Unavailable operation: show')
    stats.attempted++
    const shown = await call('show', { appHandle: target.appHandle, windowId })
    if (shown?.dispatched !== true) return shown
    stats.dispatched++
    if (shown.windowId != null && shown.windowId !== windowId) {
      throw new Error(`Targeted activation selected window ${shown.windowId} instead of ${windowId}. Inspect the current state before retrying.`)
    }
    const state = await call('getState', { appHandle: target.appHandle, windowId, details: true })
    if (state.focusedWindowId && state.focusedWindowId !== windowId) {
      throw new Error(`Activation was not confirmed: focused window is ${state.focusedWindowId}, expected ${windowId}. Inspect the current state before retrying.`)
    }
    return { ...shown, dispatched: true }
  }
  let lastButton, savedText, dialog, edits
  const completed = []
  const readback = (view, prior) => {
    if (args.table) {
      if (view.secureFocus || view.incomplete) throw new Error('Incomplete or protected table')
      if (args.frame && view.frame !== args.frame) throw new Error('Table changed. Observe the source again.')
      return { frame: view.frame, capturedAt: view.time, table: evaluateTable(parseTable(visibleParagraphs(view)), args.table) }
    }
    const frame = publicFrame(view, args.query, prior)
    if (args.query || view.secureFocus) return frame
    const paragraphs = visibleParagraphs(frame)
    if (!paragraphs) return frame
    const columns = parseTable(paragraphs)?.columns
    return { ...(columns && { columns }), paragraphs, ...(savedText && { saveReadback:
      savedText === paragraphs.join('\n') ? 'unchanged-after-shortcut' : 'changed-after-shortcut' }), ...frame }
  }
  const buttonKey = (frame, name) => createHash('sha256').update(frame).update(name).digest('hex')
  // Saving can change toolbar state while leaving all document paragraphs
  // untouched. Keep only a digest, scoped to the same application and window.
  const saveKey = text => 'save:' + createHash('sha256')
    .update(JSON.stringify([target.appHandle, windowId, text])).digest('hex')
  const result = (status, prior) => {
    const observed = readback(surface.view, prior)
    if (mission && stats.dispatched && !['value-mismatch', 'stale', 'unverified',
      'expectation-failed', 'reobserve', 'repeat-blocked'].includes(status)) {
      mission.confirm(missionVersion, { frame: surface.view.frame, status })
    }
    if (driver.guard && stats.dispatched && !surface.dirty && status !== 'repeat-blocked') {
      driver.guard.key = lastButton ? buttonKey(surface.view.frame, lastButton) : null
      driver.guard.pending = undefined
      if (observed.saveReadback === 'unchanged-after-shortcut' && args.mode === 'background') {
        driver.guard.key = saveKey(savedText)
      }
    }
    if (!surface.dirty && status !== 'stale') driver.snapshot?.put(target, surface.view)
    return finish({ status, windowId, ...(completed.length && { completed }), ...observed })
  }
  const timeout = args.timeoutMs ?? (args.op === 'watch' ? 3000 : 800)

  if (args.op === 'watch') {
    const frame = args.frame ?? (args.until ? undefined : (await surface.read()).frame)
    const found = await surface.poll({ until: args.until, frame, timeout })
    return result(found ? 'matched' : 'timeout', frame)
  }
  const mode = args.mode ?? 'preview'
  const live = mode === 'background' || mode === 'drive'
  const instant = args.op === 'task' && shortcut(args.goal)
  const form = args.op === 'task' && !instant && formGoal(args.goal)
  const steps = args.op === 'act' ? parsePlan(args.plan) : instant ? [instant] : form || null
  const planner = args.op === 'task' && !steps
  const maxRounds = args.rounds ?? (planner ? 3 : 1)
  // Authorize the scope first. Capture after any interaction with the approval UI.
  if (args.op === 'task' && !instant && live) {
    await approve({ app: args.app, windowId, mode, goal: args.goal, rounds: maxRounds })
  }
  surface.view = driver.snapshot?.take(target, args, steps)
  if (surface.view) stats.reused++
  const initial = surface.view ?? await surface.read()
  if (args.op === 'observe') return result('observed', args.frame)
  if (args.frame && args.frame !== initial.frame) return result('stale')
  // A value just pasted or filled is not evidence that a later save took place.
  // Intermediate success must be visible outside editable controls.
  const confirmed = view => args.until && contains(view.tree, args.until) &&
    view.tree.split('\n').some(row => !/\bAX(?:TextField|TextArea|ComboBox|SearchField)\b/.test(row) && contains(row, args.until))
  const submission = Boolean(form) || submits(steps)
  // A planner task may mention a label that is already visible; let the planner
  // confirm the goal instead of treating that label as proof of completion.
  if (args.until && !planner && (submission ? confirmed(initial) : contains(initial.tree, args.until))) return result('matched')
  const batch = steps?.some(step => step.receipt !== undefined)
  if (batch) {
    const ids = new Set()
    for (const step of steps) {
      if (step.op === 'menu') {
        if (!hasListItem(initial, step.text)) throw new Error('Need an exact visible row title for each menu')
        const id = resolve(step, initial, target, mode).op.params.elementId
        if (ids.has(id)) throw new Error('Dialog items must resolve to different menu buttons')
        ids.add(id)
      }
      if (step.receipt && hasListItem(initial, step.receipt)) throw new Error('Dialog receipt already visible. Inspect before retrying.')
    }
    if (!live) {
      for (const step of steps) trace.push({ op: step.op, preview: step, deferred: step.op !== 'menu',
        ...(mode === 'guide' && step.op === 'menu' && { marker: resolve(step, initial, target, mode).marker }) })
      return result(mode)
    }
  }
  if (form) {
    for (const step of form) locate(step, initial)
    stats.localForm = 1
  }
  const seen = new Set()
  for (let round = 0; round < maxRounds; round++) {
    const original = surface.view
    const before = original.frame
    const used = new Set()
    if (seen.has(before)) return result('no-progress')
    seen.add(before)
    stats.rounds++
    const source = steps ?? planSteps(driver, {
      goal: args.goal, until: args.until, observation: readback(surface.view),
      previous: trace.map(t => t.op),
    }, signal, stats)
    let end, checked = false, acted = false, independent = true
    const deferred = []
    // A pending `until` can become true after any edit. Never defer past a
    // confirmation: the sequential path must be able to stop at that point.
    // A streaming planner may also defer adjacent edits: the next non-edit
    // line (or the end of the stream) settles and verifies all of them first.
    const batchEdits = driver.deferEdits === true && args.until === undefined &&
      (!!steps || args.op === 'task')
    const settle = async () => {
      if (!deferred.length) return
      const checks = deferred.splice(0)
      const view = await surface.read()
      if (checks.some(verify => !verify(view))) return result('value-mismatch')
      mission?.confirm(missionVersion, { frame: view.frame, status: 'field-echo' })
      if (confirmed(view)) return result('matched')
    }
    const canDefer = (step, view) => {
      if (!batchEdits || !live || view.incomplete || view.secureFocus || !step.name ||
          !['fill', 'check', 'uncheck'].includes(step.op) ||
          step.receipt !== undefined || step.changes !== undefined || now() - view.at > 2500) return false
      try {
        const resolved = locate(step, view)
        if (!resolved) return false
        const action = resolve(resolved, view, target, mode)
        if (action.approval) return false
        const id = action.op.params.elementId
        return Boolean(id && postcondition(resolved, view, id))
      } catch { return false }
    }
    for await (let step of source) {
      signal.throwIfAborted()
      let deferRead = false
      if (deferred.length) {
        deferRead = canDefer(step, surface.view)
        if (!deferRead) {
          const settled = await settle()
          if (settled) return settled
        }
      }
      if (isEnd(step)) { end = step.op; break }
      if (trace.length >= limits.lines) throw new Error('Command budget exhausted')
      if (step.op === 'wait' || step.op === 'expect') {
        if (live && step.op === 'wait') await delay(step.ms, undefined, { signal })
        if (live && step.op === 'expect') {
          if (args.screenOnly) throw new Error('Expect needs accessibility text')
          const recent = !surface.dirty && now() - surface.view.at <= 100
          if (!(recent && satisfies(surface.view, step.text)) &&
              !await surface.poll({ assertion: step.text, timeout })) return result('expectation-failed')
          checked = true
        }
        trace.push({ op: step.op })
        continue
      }
      checked = false
      const named = !!step.name
      if (live && surface.dirty && !deferRead && (named || step.changes || step.op === 'menu' || step.op === 'find' || ['key', 'type', 'paste'].includes(step.op))) {
        await surface.read()
        if (confirmed(surface.view)) return result('matched')
      }
      if (live && acted && step.op === 'find' && !contains(surface.view.tree, step.text)) {
        await surface.poll({ until: step.text, timeout })
      }
      if (live && acted && step.id) {
        if (!independent || mode !== 'background' || used.has(step.id)) return resultAfterRefresh('reobserve')
        const rebound = rebind(step, original, surface.view)
        if (!rebound) {
          if (steps || !args.until) return resultAfterRefresh('reobserve')
          end = 'refresh'
          break
        }
        used.add(step.id)
        step = rebound
      } else if (step.id) used.add(step.id)
      if (batch && step.op === 'menu') {
        if (!hasListItem(surface.view, step.text)) return result('reobserve')
        dialog = { menu: step.text, collected: [] }
        edits = []
      }
      if (batch && step.op === 'find') {
        const command = menuCommand(surface.view, step.text)
        if (!command) throw new Error('Need one exact menu command in a complete tree')
        step = command
      }
      if (batch && step.op === 'fill') edits.push(step)
      const closing = step.receipt !== undefined ? step : undefined
      let edit
      if (step.changes) {
        if (!live) {
          trace.push({ op: step.op, preview: step, approval: true })
          continue
        }
        edit = replaceLines(surface.view, step.changes, step.op === 'replace-document')
        step = { op: 'paste', text: edit.text }
      }
      if (named) {
        if (live && acted && !contains(surface.view.tree, step.name)) {
          await surface.poll({ until: step.name, timeout })
        }
        if (step.op === 'read-field') {
          dialog.collected.push([step.name, readField(surface.view, step.name)])
          trace.push({ op: step.op })
          continue
        }
        if (closing && edits.some(edit => locate(edit, surface.view))) return result('value-mismatch')
        const resolved = locate(step, surface.view)
        if (!resolved) {
          trace.push({ op: step.op, skipped: true })
          continue
        }
        step = resolved
      }
      // A background pointer click may report dispatch even when the app ignores it.
      if (!steps && mode === 'background' && step.op === 'click' && step.id &&
          ['CheckBox', 'Button'].includes(describe(surface.view.elements.get(step.id))?.role)) {
        step = { op: 'invoke', id: step.id }
      }
      if (live && acted && ['click', 'hold', 'drag', 'activate'].includes(step.op)) return resultAfterRefresh('reobserve')
      if (live && now() - surface.view.at > 2500) await surface.verifyUnchanged()
      let action = resolve(step, surface.view, target, mode)
      const item = describe(surface.view.elements.get(action.op.params.elementId))
      if (step.op === 'set' && item && !named && !args.frame && step.text.startsWith(item.name + ' = ')) {
        throw new Error('Field label repeated in the value. Use fill LABEL = VALUE, or set ID VALUE without the label. For a literal assignment supply a verified frame.')
      }
      if (!live) {
        trace.push({ op: step.op, preview: step, approval: action.approval, label: action.label,
          ...(action.snapped && { snapped: true }),
          ...(mode === 'guide' && { marker: action.marker }) })
        continue
      }
      const button = item?.role === 'Button' && ['click', 'invoke'].includes(action.op.method)
      const pending = driver.guard?.pending
      const samePendingTarget = pending?.appHandle === target.appHandle && pending?.windowId === windowId
      if (button && !args.frame && (driver.guard?.key === buttonKey(surface.view.frame, item.name) ||
          (samePendingTarget && pending.kind === 'button' && pending.name === item.name))) {
        return result('repeat-blocked')
      }
      const save = action.op.method === 'pressKey' && step.key === 's' &&
        step.mods.length === 1 && step.mods[0] === 'command'
      const savePendingKey = save ? saveKey(visibleParagraphs(surface.view)?.join('\n')) : undefined
      if (save && mode === 'background' && !stats.dispatched && !args.frame && !args.query &&
          !surface.view.secureFocus && (driver.guard?.key?.startsWith('save:') ||
          (samePendingTarget && pending.kind === 'save'))) {
        const paragraphs = visibleParagraphs(surface.view)
        if (paragraphs && (driver.guard.key === saveKey(paragraphs.join('\n')) ||
            (samePendingTarget && pending.kind === 'save' && pending.key === saveKey(paragraphs.join('\n'))))) {
          return { ...result('repeat-blocked'), saveReadback: 'repeat-blocked' }
        }
      }
      if (action.approval || edit) {
        if (surface.dirty) return resultAfterRefresh('reobserve')
        await approve({ app: args.app, windowId, mode, step, label: action.label })
        await surface.verifyUnchanged()
        action = resolve(step, surface.view, target, mode)
      }
      const sent = now()
      stats.firstInputMs ??= sent - start
      const { method, params } = action.op
      mission?.setApprovalRequirement(Boolean(action.approval || edit))
      const verify = edit?.verify ?? ((named || !steps || step.op === 'set') &&
        params.elementId && postcondition(step, surface.view, params.elementId))
      independent &&= !edit && !!verify
      let response
      const targetedActivation = step.op === 'activate' && args.windowId !== undefined
      if (targetedActivation) {
        response = await activateTarget()
      } else {
        stats.attempted++
        response = await call(method, params)
      }
      stats.inputMs += now() - sent
      if (response?.dispatched !== true) throw new Error('Input was not dispatched')
      if (driver.guard) {
        // From acknowledgement until a real readback result, a retry cannot
        // tell whether the button/save landed. Persist intent, not success;
        // only result() may replace it with a post-action digest.
        if (button) driver.guard.pending = {
          kind: 'button', appHandle: target.appHandle, windowId, name: item.name,
        }
        else if (save) driver.guard.pending = {
          kind: 'save', appHandle: target.appHandle, windowId, key: savePendingKey,
        }
      }
      if (save && !args.query && !surface.view.secureFocus) {
        savedText = visibleParagraphs(surface.view)?.join('\n')
      } else savedText = undefined
      lastButton = button ? item.name : undefined
      if (!targetedActivation) stats.dispatched++
      surface.dirty = true
      acted = true
      trace.push({ op: step.op, ms: Math.round((now() - sent) * 100) / 100,
        ...(action.snapped && { snapped: true }) })
      if (closing) {
        const matches = view => dialogClosed(view, closing.name, closing.receipt, dialog.menu)
        if (!await surface.poll({ matches, timeout })) return result('unverified')
        completed.push(dialog)
        mission?.confirm(missionVersion, { frame: surface.view.frame, status: 'dialog-receipt' })
        checked = true
        continue
      }
      // Never wait for a trailing model response or dispatch a queued step after success.
      if (verify || (!steps && args.until)) {
        if (batchEdits && verify) {
          deferred.push(verify)
          continue
        }
        const next = await surface.read()
        if (verify && !verify(next)) return result('value-mismatch')
        if (verify) mission?.confirm(missionVersion, { frame: next.frame, status: 'field-echo' })
        if (confirmed(next)) return result('matched')
      }
    }
    if (deferred.length) {
      const settled = await settle()
      if (settled) return settled
    }
    if (!live) return result(mode)
    if (!steps && end === 'refresh' && round + 1 < maxRounds) {
      // A refresh means the planner needs a new tree. Wait briefly for the frame
      // to change, then plan again instead of burning the full receipt timeout.
      if (surface.dirty) await surface.read()
      if (surface.view.frame === before) {
        await surface.poll({ frame: before, timeout: Math.min(timeout, 500) })
      }
      if (surface.view.frame !== before) {
        if (args.until && confirmed(surface.view)) return result('matched')
        continue
      }
      return result('no-progress')
    }
    if (args.until) {
      if (await surface.poll({ until: args.until, timeout, matches: submission ? confirmed : undefined })) return result('matched')
      if (steps || end === 'done') return result('unverified')
    } else {
      return resultAfterRefresh(checked ? 'matched' : stats.dispatched ? 'dispatched' : 'unverified')
    }
  }
  return result('unverified')

  async function resultAfterRefresh(status) {
    if (surface.dirty) await surface.read()
    return result(status)
  }
}
