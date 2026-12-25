// Seeded, deterministic model checks for Mission. The reference model below
// tracks permissions and an append-only audit story; it does not import or
// call any production helper. Every rejected operation is caught and the
// generated sequence continues with the remaining events.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mission, PROTOCOL_VERSION } from '../../src/runtime/mission.js'

const NOW = 1_780_000_000_000
const TARGET = Object.freeze({ appHandle: 'property-app', windowId: 'property-window' })
const OTHER_APP = Object.freeze({ appHandle: 'other-app', windowId: TARGET.windowId })
const OTHER_WINDOW = Object.freeze({ appHandle: TARGET.appHandle, windowId: 'other-window' })
const READ_METHODS = Object.freeze([
  'status', 'getCapabilities', 'getApp', 'listApps', 'findApps', 'listWindows', 'getState',
  'getAccessibilityTree', 'screenshot', 'observe', 'history',
])
const WRITE_METHODS = Object.freeze(['click', 'typeText', 'pressKey', 'drag'])
const POOR_OUTCOMES = Object.freeze([
  'unverified', 'timeout', 'no-progress', 'dispatched', 'observed', 'value-mismatch', 'expectation-failed',
])
const SEEDS = Object.freeze([
  0x5eed0001, 0x5eed0002, 0x5eed0003, 0x5eed0004, 0x5eed0005, 0x5eed0006,
  0x5eed0007, 0x5eed0008, 0x5eed0009, 0x5eed000a, 0x5eed000b, 0x5eed000c,
  0x5eed000d, 0x5eed000e, 0x5eed000f, 0x5eed0010,
])
const STEPS_PER_SEED = 180

// Mulberry32: all choices, including error injections, come from this stream.
function seeded(seed) {
  let state = seed >>> 0
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const roll = (rng, sides = 100) => Math.floor(rng() * sides)
const choose = (rng, values) => values[roll(rng, values.length)]
function weighted(rng, entries) {
  let ticket = roll(rng, entries.reduce((sum, [, weight]) => sum + weight, 0))
  for (const [value, weight] of entries) {
    if (ticket < weight) return value
    ticket -= weight
  }
  throw new Error('weighted choice fell through')
}

const hash = seed => `0x${seed.toString(16).padStart(8, '0')}`
const coded = code => Object.assign(new Error(code), { code })
const asError = value => ({ name: value.name, code: value.code })
const kindOf = detail => detail?.goal !== undefined ? 'task' : 'action'
const trimmedGoal = value => {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('goal')
  if (value.length > 4000) throw new RangeError('goal')
  return value.trim()
}

// ---------------------------------------------------------------------------
// Independent reference model.
// The model keeps grants as three separate capabilities next to the pending
// request. Its snapshots are plain values; opaque approval UUIDs are replaced
// by a placeholder because neither their randomness nor their spelling is part
// of the transition semantics under test.
// ---------------------------------------------------------------------------

function reference(seed, kind) {
  return {
    protocol: PROTOCOL_VERSION, id: `property-${kind}-${seed}`, session: `session-${seed}`, kind,
    version: 1, status: 'active', goal: 'Original goal', target: { ...TARGET },
    approval: undefined, taskGrant: undefined, oneShot: undefined, strict: true, seq: 0,
    ledger: { confirmed: [], uncertain: [], openQuestions: [] }, outcome: undefined,
    createdAt: NOW, updatedAt: NOW,
  }
}

function requireCurrent(model, version) {
  if (model.status !== 'active') throw coded('MISSION_TERMINAL')
  if (model.version !== version) throw coded('MISSION_STALE')
}

function refSnapshot(model) {
  return {
    protocol: model.protocol, id: model.id, session: model.session, kind: model.kind,
    version: model.version, status: model.status, goal: model.goal,
    target: model.target && { ...model.target },
    approval: model.approval && {
      id: '<opaque>', kind: model.approval.kind, version: model.approval.version,
      granted: model.approval.granted,
    },
    ledger: structuredClone(model.ledger), outcome: model.outcome && structuredClone(model.outcome),
    createdAt: model.createdAt, updatedAt: model.updatedAt,
  }
}

function refReview(model, detail) {
  return {
    ...detail, protocol: model.protocol,
    mission: { id: model.id, version: model.version, kind: model.kind },
    risk: kindOf(detail), target: model.target && { ...model.target },
  }
}

function refBind(model, target) {
  if (!target?.appHandle || !target?.windowId) throw new TypeError('target')
  if (model.status !== 'active') throw coded('MISSION_TERMINAL')
  if (model.target && (model.target.appHandle !== target.appHandle || model.target.windowId !== target.windowId)) {
    throw coded('MISSION_TARGET_CHANGED')
  }
  model.target = { appHandle: target.appHandle, windowId: target.windowId }
  model.updatedAt = NOW
}

function refRequest(model, version, detail) {
  requireCurrent(model, version)
  const kind = kindOf(detail)
  if (kind === 'task' && model.kind !== 'task') throw coded('MISSION_NOT_TASK')
  model.oneShot = undefined
  model.approval = {
    id: '<opaque>', kind, version, granted: false,
    target: model.target && { ...model.target }, updatedAt: NOW,
  }
  model.updatedAt = NOW
  return {
    id: '<opaque>', kind: model.approval.kind, version: model.approval.version,
    granted: model.approval.granted,
  }
}

function refGrant(model, version, detail) {
  const approval = model.approval
  if (!approval || approval.version !== version || approval.kind !== kindOf(detail)) {
    throw coded('MISSION_APPROVAL_STALE')
  }
  requireCurrent(model, version)
  if (model.target && (approval.target?.appHandle !== model.target.appHandle ||
      approval.target?.windowId !== model.target.windowId)) {
    model.approval = undefined
    throw coded('MISSION_TARGET_CHANGED')
  }
  if (approval.kind === 'task') {
    model.taskGrant = { version, target: { ...approval.target } }
    approval.granted = true
  } else {
    model.approval = undefined
    model.oneShot = { ...approval, granted: true }
  }
  model.updatedAt = NOW
  return true
}

function refBefore(model, event) {
  const { method, params } = event
  if (model.status !== 'active') throw coded('MISSION_TERMINAL')
  if (model.approval && model.approval.version !== model.version) {
    model.approval = undefined
    throw coded('MISSION_APPROVAL_STALE')
  }
  if (model.target) {
    if (params.appHandle !== undefined && params.appHandle !== model.target.appHandle) {
      throw coded('MISSION_TARGET_CHANGED')
    }
    if (params.windowId !== undefined && params.windowId !== model.target.windowId) {
      throw coded('MISSION_TARGET_CHANGED')
    }
  }
  if (READ_METHODS.includes(method)) return undefined

  const granted = model.approval?.granted && model.approval.version === model.version
  const reusable = model.taskGrant?.version === model.version &&
    model.taskGrant.target?.appHandle === model.target?.appHandle &&
    model.taskGrant.target?.windowId === model.target?.windowId
  const proof = granted ? model.approval : reusable ? model.taskGrant : model.oneShot
  if (!proof && model.strict) throw coded('MISSION_APPROVAL_REQUIRED')
  if (proof && (proof.version !== model.version ||
      proof.target?.appHandle !== model.target?.appHandle ||
      proof.target?.windowId !== model.target?.windowId)) {
    model.approval = model.taskGrant = model.oneShot = undefined
    throw coded('MISSION_APPROVAL_STALE')
  }

  // Passing an authorization boundary spends a single-use pass, and an
  // unmarked runner step is single-use too. A reusable task grant remains.
  model.oneShot = undefined
  model.strict = true
  const token = {
    id: ++model.seq, method, version: model.version, status: 'inflight', at: NOW,
  }
  model.ledger.uncertain.push(token)
  if (model.ledger.uncertain.length > 32) model.ledger.uncertain.shift()
  model.updatedAt = NOW
  return { ...token }
}

function refAfter(model, event) {
  const { token, result, error } = event
  if (!token || model.status !== 'active') return undefined
  const entry = model.ledger.uncertain.find(item => item.id === token.id && item.version === token.version)
  if (!entry) return undefined
  // The latest transport reply for this exact token wins. In particular, this
  // model is intentionally non-sticky and is not asserting "ever uncertain".
  const unresolved = Boolean(error) || token.version !== model.version || result?.dispatched !== true
  entry.status = unresolved ? 'uncertain' : 'acknowledged'
  entry.settledAt = NOW
  model.updatedAt = NOW
  return undefined
}

function refConfirm(model, version, evidence = {}) {
  requireCurrent(model, version)
  const proven = model.ledger.uncertain.filter(item => item.version === version && item.status === 'acknowledged')
  if (proven.length === 0) return 0
  const ids = new Set(proven.map(item => item.id))
  model.ledger.uncertain = model.ledger.uncertain.filter(item => !(item.version === version && ids.has(item.id)))
  for (const item of proven) {
    model.ledger.confirmed.push({
      id: item.id, method: item.method, version: item.version,
      verification: evidence.kind ?? 'fresh-read', status: evidence.status ?? 'matched',
      frame: evidence.frame, at: NOW,
    })
  }
  if (model.ledger.confirmed.length > 32) model.ledger.confirmed.splice(0, model.ledger.confirmed.length - 32)
  model.updatedAt = NOW
  return proven.length
}

function refSteer(model, goal) {
  if (model.status !== 'active') throw coded('MISSION_TERMINAL')
  if (model.kind !== 'task') throw coded('MISSION_NOT_STEERABLE')
  const replacement = trimmedGoal(goal)
  for (const item of model.ledger.uncertain) {
    if (item.status === 'acknowledged') item.status = 'uncertain'
  }
  model.version++
  model.goal = replacement
  model.approval = model.taskGrant = model.oneShot = undefined
  model.outcome = undefined
  model.strict = true
  model.updatedAt = NOW
  return refSnapshot(model)
}

function refFinish(model, resultStatus, evidence = {}) {
  if (model.status !== 'active') return refSnapshot(model)
  const completed = resultStatus === 'matched'
  for (const item of model.ledger.uncertain) {
    if (item.status === 'inflight' || item.status === 'acknowledged') item.status = 'uncertain'
  }
  model.status = completed ? 'completed' : 'paused'
  model.finishedByFinish = true
  model.approval = model.taskGrant = model.oneShot = undefined
  model.outcome = { status: resultStatus, frame: evidence.frame, at: NOW }
  if (completed) {
    model.ledger.confirmed.push({
      id: ++model.seq, method: 'goal', version: model.version,
      verification: evidence.kind ?? 'postcondition', status: resultStatus,
      frame: evidence.frame, at: NOW,
    })
    if (model.ledger.confirmed.length > 32) model.ledger.confirmed.shift()
  }
  model.updatedAt = NOW
  return refSnapshot(model)
}

function refFail(model, error, aborted = false) {
  if (model.status !== 'active') return refSnapshot(model)
  for (const item of model.ledger.uncertain) {
    if (item.status === 'inflight' || item.status === 'acknowledged') item.status = 'uncertain'
  }
  model.status = aborted ? 'cancelled' : 'failed'
  model.approval = model.taskGrant = model.oneShot = undefined
  model.outcome = { status: model.status, code: error?.code || error?.name || 'ERROR', at: NOW }
  model.updatedAt = NOW
  return refSnapshot(model)
}

function refCancel(model) {
  if (model.status !== 'active') return false
  for (const item of model.ledger.uncertain) {
    if (item.status === 'inflight' || item.status === 'acknowledged') item.status = 'uncertain'
  }
  model.status = 'cancelled'
  model.approval = model.taskGrant = model.oneShot = undefined
  model.outcome = { status: 'cancelled', at: NOW }
  model.updatedAt = NOW
  return true
}

function transition(model, event) {
  switch (event.op) {
    case 'request': return refRequest(model, event.version, event.detail)
    case 'grant': return refGrant(model, event.version, event.detail)
    case 'before': return refBefore(model, event)
    case 'after': return refAfter(model, event)
    case 'confirm': return refConfirm(model, event.version, event.evidence)
    case 'steer': return refSteer(model, event.goal)
    case 'bind': return refBind(model, event.target)
    case 'setRequirement': model.strict = Boolean(event.required); return undefined
    case 'finish': return refFinish(model, event.resultStatus, event.evidence)
    case 'fail': return refFail(model, event.error, event.aborted)
    case 'cancel': return refCancel(model)
    case 'review': return refReview(model, event.detail)
    case 'snapshot': return refSnapshot(model)
    default: throw new Error(`unknown generated operation ${event.op}`)
  }
}

// ---------------------------------------------------------------------------
// Actual API adapter and value comparison.
// ---------------------------------------------------------------------------

function actualMission(seed, kind) {
  const mission = new Mission('Original goal', {
    kind, id: `property-${kind}-${seed}`, session: `session-${seed}`, now: () => NOW,
  })
  mission.bind({ ...TARGET })
  return mission
}

function callActual(mission, event) {
  switch (event.op) {
    case 'request': return mission.requestApproval(event.version, event.detail)
    case 'grant': return mission.grant(event.version, event.detail)
    case 'before': return mission.before(event.method, event.params)
    case 'after': return mission.after(event.token, event.result, event.error)
    case 'confirm': return mission.confirm(event.version, event.evidence)
    case 'steer': return mission.steer(event.goal)
    case 'bind': return mission.bind(event.target)
    case 'setRequirement': return mission.setApprovalRequirement(event.required)
    case 'finish': return mission.finish(event.resultStatus, event.evidence)
    case 'fail': return mission.fail(event.error, { aborted: event.aborted })
    case 'cancel': return mission.cancel()
    case 'review': return mission.review(event.detail)
    case 'snapshot': return mission.snapshot()
    default: throw new Error(`unknown generated operation ${event.op}`)
  }
}

function plainSnapshot(snapshot) {
  return {
    protocol: snapshot.protocol, id: snapshot.id, session: snapshot.session, kind: snapshot.kind,
    version: snapshot.version, status: snapshot.status, goal: snapshot.goal,
    target: snapshot.target && { appHandle: snapshot.target.appHandle, windowId: snapshot.target.windowId },
    approval: snapshot.approval && {
      id: '<opaque>', kind: snapshot.approval.kind, version: snapshot.approval.version,
      granted: snapshot.approval.granted,
    },
    ledger: structuredClone(snapshot.ledger), outcome: structuredClone(snapshot.outcome),
    createdAt: snapshot.createdAt, updatedAt: snapshot.updatedAt,
  }
}

const SNAPSHOT_RETURNS = new Set(['steer', 'finish', 'fail', 'snapshot'])
function returnedValue(op, value) {
  if (SNAPSHOT_RETURNS.has(op)) return plainSnapshot(value)
  if (op === 'request') {
    return { id: '<opaque>', kind: value.kind, version: value.version, granted: value.granted }
  }
  return value
}

function invoke(thunk) {
  try {
    return { ok: true, value: thunk() }
  } catch (error) {
    return { ok: false, error }
  }
}

function describeEvent(event) {
  if (event.op === 'after') {
    return `after(token=${event.token ? `${event.token.id}@${event.token.version}` : String(event.token)},` +
      ` result=${JSON.stringify(event.result)}, error=${event.error?.code || event.error?.name || String(event.error)})`
  }
  if (event.op === 'before') return `before(${event.method},${JSON.stringify(event.params)})`
  if (event.op === 'request' || event.op === 'grant') {
    return `${event.op}(v${event.version},${kindOf(event.detail)})`
  }
  if (event.op === 'confirm') return `confirm(v${event.version},${JSON.stringify(event.evidence)})`
  if (event.op === 'steer') return `steer(${JSON.stringify(event.goal)})`
  if (event.op === 'bind') return `bind(${JSON.stringify(event.target)})`
  if (event.op === 'finish') return `finish(${event.resultStatus})`
  if (event.op === 'fail') return `fail(${event.error?.code || event.error?.name || 'anonymous'},aborted=${event.aborted})`
  return JSON.stringify(event)
}

// ---------------------------------------------------------------------------
// Trace generator. First build a busy active history, then exercise terminal
// races. Illegal operations remain in the stream and never stop generation.
// ---------------------------------------------------------------------------

function makeBeforeEvent(rng) {
  const method = roll(rng) < 23 ? choose(rng, READ_METHODS) : choose(rng, WRITE_METHODS)
  const shape = roll(rng, 10)
  const params = shape < 6 ? { ...TARGET }
    : shape === 6 ? { ...OTHER_APP }
      : shape === 7 ? { ...OTHER_APP, windowId: OTHER_WINDOW.windowId }
        : shape === 8 ? {} : { windowId: TARGET.windowId }
  return { op: 'before', method, params }
}

function makeAfterEvent(rng, step, knownTokens, snapshot) {
  const unresolved = snapshot.ledger.uncertain
  let token
  const source = roll(rng)
  if (knownTokens.length > 0 && source < 16) {
    token = knownTokens.at(-1) // immediate duplicate, possibly on an already settled token
  } else if (knownTokens.length > 0 && source < 56) {
    token = choose(rng, knownTokens)
  } else if (unresolved.length > 0 && source < 72) {
    token = unresolved.at(-1)
  } else if (unresolved.length > 0 && source < 87) {
    token = unresolved[0]
  } else if (source < 92 && knownTokens.length > 0) {
    token = knownTokens[0] // likely evicted, confirmed, or from a retired version
  } else if (source < 96) {
    token = null
  } else {
    token = { id: 900_000 + step, version: snapshot.version }
  }

  const reply = roll(rng)
  let result
  let error
  if (reply < 45) result = { dispatched: true }
  else if (reply < 54) result = { dispatched: false }
  else if (reply < 62) result = {}
  else if (reply < 69) result = undefined
  else if (reply < 74) result = { dispatched: 'true' }
  else if (reply < 78) result = { dispatched: 1 }
  else if (reply < 87) {
    result = { dispatched: true }
    error = Object.assign(new Error('transport response failed'), { code: 'E_TRANSPORT' })
  } else if (reply < 93) {
    result = { dispatched: false }
    error = new Error('ambiguous transport outcome')
  } else if (reply < 97) {
    result = { dispatched: true }
    error = { code: 'E_TRANSPORT' }
  } else {
    result = { dispatched: true, error: new Error('result payload is not the third argument') }
  }
  return { op: 'after', token, result, error }
}

function makeFailure(rng) {
  const shape = roll(rng, 6)
  if (shape === 0) return Object.assign(new Error('driver failed'), { code: 'E_DRIVER' })
  if (shape === 1) return new TypeError('bad input')
  if (shape === 2) return { code: 'E_PLAIN' }
  if (shape === 3) return { name: 'NamedWithoutCode' }
  if (shape === 4) return undefined
  return new Error('no explicit code')
}

function makeEvent(rng, step, actual, kind, knownTokens) {
  const snapshot = actual.snapshot()
  const active = snapshot.status === 'active'
  const base = [
    ['request', 9], ['grant', 12], ['before', 22], ['after', 20], ['confirm', 14], ['steer', 4],
    ['bind', 4], ['setRequirement', 5], ['review', 2], ['snapshot', 3],
  ]
  const full = [...base, ['finish', 5], ['fail', 2], ['cancel', 2]]
  const op = active && step <= 80 ? weighted(rng, base)
    : active && step <= STEPS_PER_SEED - 25 ? weighted(rng, full)
      : active ? weighted(rng, [['finish', 55], ['fail', 25], ['cancel', 20]])
        : weighted(rng, full)

  if (op === 'request') {
    const detail = roll(rng, 2) === 0 ? { goal: `Purpose ${step}` } : { op: 'typeText', button: 'Send' }
    const version = roll(rng, 100) < 86 ? snapshot.version
      : snapshot.version > 1 ? snapshot.version - 1 : snapshot.version + 1
    return { op, version, detail }
  }
  if (op === 'grant') {
    const pending = actual.approval
    const detailKind = pending && roll(rng, 100) < 78 ? pending.kind : (roll(rng, 2) ? 'action' : 'task')
    const detail = detailKind === 'task' ? { goal: `Grant ${step}` } : { op: 'pressKey', key: 'Enter' }
    const version = pending && roll(rng, 100) < 86 ? pending.version
      : roll(rng, 2) ? snapshot.version : snapshot.version + 1
    return { op, version, detail }
  }
  if (op === 'before') return makeBeforeEvent(rng)
  if (op === 'after') return makeAfterEvent(rng, step, knownTokens, snapshot)
  if (op === 'confirm') {
    const version = roll(rng, 100) < 86 ? snapshot.version
      : snapshot.version > 1 ? snapshot.version - 1 : snapshot.version + 1
    const evidence = roll(rng, 4) === 0 ? undefined : {
      kind: choose(rng, ['readback', 'field-echo', 'dialog-receipt']),
      status: choose(rng, ['matched', 'fresh', 'confirmed']), frame: `frame-${step}`,
    }
    return { op, version, evidence }
  }
  if (op === 'steer') {
    const shape = roll(rng, 100)
    const goal = shape < 82 ? `  Revised objective ${step}  `
      : shape < 92 ? ' \t\n ' : shape < 97 ? 'x'.repeat(4001) : 42
    return { op, goal }
  }
  if (op === 'bind') {
    const shape = roll(rng, 10)
    const target = shape < 7 ? { ...TARGET } : shape === 7 ? { ...OTHER_APP }
      : shape === 8 ? { ...OTHER_WINDOW } : {}
    return { op, target }
  }
  if (op === 'setRequirement') return { op, required: roll(rng, 4) === 0 }
  if (op === 'review') {
    return {
      op, detail: roll(rng, 2) ? { op: 'act', goal: 'task-level review', note: step }
        : { op: 'act', risk: 'spoof', protocol: 77, mission: { version: -1 }, target: { ...OTHER_APP }, note: step },
    }
  }
  if (op === 'finish') {
    const resultStatus = roll(rng, 100) < 42 ? 'matched' : choose(rng, POOR_OUTCOMES)
    const evidence = roll(rng, 4) === 0 ? undefined
      : { frame: `finish-${step}`, kind: choose(rng, ['task-goal', 'operation-goal', 'postcondition']) }
    return { op, resultStatus, evidence }
  }
  if (op === 'fail') return { op, error: makeFailure(rng), aborted: roll(rng, 100) < 28 }
  if (op === 'review' || op === 'snapshot' || op === 'cancel') return { op }
  return { op }
}

function runTrace(seed) {
  const rng = seeded(seed)
  const kind = seed % 5 === 0 ? 'operation' : 'task'
  const actual = actualMission(seed, kind)
  const model = reference(seed, kind)
  const knownTokens = []
  const events = []
  const stats = {
    seed: hash(seed), kind, planned: STEPS_PER_SEED, steps: 0, accepted: 0, rejected: 0,
    attempts: Object.create(null), ok: Object.create(null), errors: Object.create(null),
    acceptedTokens: 0, confirms: 0, receipts: 0, cleanAcks: 0, dirtyAcks: 0,
    duplicateSettlementAttempts: 0, oldTokenAttempts: 0, versions: 1,
    statuses: Object.create(null), maxUnresolved: 0, maxConfirmed: 0,
  }
  const bump = (table, key) => { table[key] = (table[key] || 0) + 1 }

  for (let step = 1; step <= STEPS_PER_SEED; step++) {
    const before = actual.snapshot()
    const event = makeEvent(rng, step, actual, kind, knownTokens)
    const label = `${step}:${describeEvent(event)}`
    events.push(label)
    bump(stats.attempts, event.op)
    stats.steps++
    stats.statuses[before.status] = (stats.statuses[before.status] || 0) + 1
    if (event.op === 'after') {
      const entry = before.ledger.uncertain.find(item => item.id === event.token?.id && item.version === event.token?.version)
      if (entry && entry.status !== 'inflight') stats.duplicateSettlementAttempts++
      if (event.token && event.token.version !== before.version) stats.oldTokenAttempts++
    }

    const expected = invoke(() => transition(model, event))
    const observed = invoke(() => callActual(actual, event))
    const context = `seed ${hash(seed)} (${kind}), step ${step}, ${label}\n` +
      `event ${JSON.stringify(event, (key, value) => value instanceof Error ? asError(value) : value)}\n` +
      `recent trace:\n${events.slice(-18).join('\n')}`
    assert.equal(observed.ok, expected.ok,
      `${context}\nexpected ${expected.ok ? 'a return' : `error ${expected.error.name}/${expected.error.code}`}, ` +
      `got ${observed.ok ? 'a return' : `error ${observed.error?.name}/${observed.error?.code}`}`)
    const after = actual.snapshot()
    if (expected.ok) {
      const returned = returnedValue(event.op, observed.value)
      assert.deepEqual(returned, expected.value, `${context}\nreturn value differs`)
    } else {
      assert.equal(observed.error?.name, expected.error.name, `${context}\nerror class differs`)
      assert.equal(observed.error?.code, expected.error.code, `${context}\nerror code differs`)
    }
    const observedState = plainSnapshot(after)
    assert.deepEqual(observedState, refSnapshot(model), `${context}\npost-state differs`)

    if (expected.ok) {
      stats.accepted++
      bump(stats.ok, event.op)
      if (event.op === 'before' && observed.value !== undefined) {
        knownTokens.push({ ...observed.value })
        stats.acceptedTokens++
      }
      if (event.op === 'confirm') {
        stats.confirms++
        stats.receipts += observed.value
      }
      if (event.op === 'after' && event.token) {
        const prior = before.ledger.uncertain.find(item => item.id === event.token.id && item.version === event.token.version)
        const now = after.ledger.uncertain.find(item => item.id === event.token.id && item.version === event.token.version)
        if (prior && now?.status === 'acknowledged' && prior.status === 'inflight') stats.cleanAcks++
        if (prior && now?.status === 'uncertain' && prior.status !== 'uncertain') stats.dirtyAcks++
      }
    } else {
      stats.rejected++
      bump(stats.errors, expected.error.code || expected.error.name)
    }
    stats.versions = Math.max(stats.versions, after.version)
    stats.maxUnresolved = Math.max(stats.maxUnresolved, after.ledger.uncertain.length)
    stats.maxConfirmed = Math.max(stats.maxConfirmed, after.ledger.confirmed.length)
  }
  return { stats, events }
}

test('seeded model traces: approvals, inputs, receipts, steering and termination stay in lockstep', () => {
  const runs = SEEDS.map(seed => {
    const run = runTrace(seed)
    console.log(`MISSION_PROPERTY_SEED ${JSON.stringify(run.stats)}`)
    return run
  })
  // Replaying the same seed produces exactly the same generated event stream.
  const replay = runTrace(SEEDS[0])
  assert.deepEqual(replay.events, runs[0].events, 'the first seed must reproduce byte-for-byte event choices')

  const total = {
    seeds: runs.length, steps: 0, accepted: 0, rejected: 0, attempts: {}, ok: {}, errors: {},
    acceptedTokens: 0, confirms: 0, receipts: 0, cleanAcks: 0, dirtyAcks: 0,
    duplicateSettlementAttempts: 0, oldTokenAttempts: 0, maxVersion: 1, maxUnresolved: 0, maxConfirmed: 0,
    statuses: {},
  }
  for (const { stats } of runs) {
    for (const key of ['steps', 'accepted', 'rejected', 'acceptedTokens', 'confirms', 'receipts', 'cleanAcks',
      'dirtyAcks', 'duplicateSettlementAttempts', 'oldTokenAttempts']) total[key] += stats[key]
    total.maxVersion = Math.max(total.maxVersion, stats.versions)
    total.maxUnresolved = Math.max(total.maxUnresolved, stats.maxUnresolved)
    total.maxConfirmed = Math.max(total.maxConfirmed, stats.maxConfirmed)
    for (const group of ['attempts', 'errors', 'statuses']) {
      for (const [key, value] of Object.entries(stats[group])) total[group][key] = (total[group][key] || 0) + value
    }
    for (const [key, value] of Object.entries(stats.ok)) {
      // Review/snapshot are included in attempts. Counts here are over successful calls.
      total.ok[key] = (total.ok[key] || 0) + value
    }
  }
  console.log(`MISSION_PROPERTY_TOTAL ${JSON.stringify(total)}`)
  assert.equal(total.steps, SEEDS.length * STEPS_PER_SEED)
  assert.ok(total.accepted > 100 && total.rejected > 100, 'both accepted transitions and rejected attempts must be plentiful')
  assert.ok(total.acceptedTokens >= 40, 'the generated streams must authorize many real inputs')
  assert.ok(total.confirms >= 10 && total.receipts >= 10, 'fresh confirmations must transfer receipts')
  assert.ok(total.cleanAcks >= 20 && total.dirtyAcks >= 20, 'both positive and non-positive acknowledgements must occur')
  assert.ok(total.duplicateSettlementAttempts >= 20, 'already settled tokens must be acknowledged more than once')
  assert.ok(total.oldTokenAttempts >= 10, 'late acknowledgements from an older objective version must occur')
  assert.ok(total.maxVersion >= 3, 'steering must produce several objective versions')
  for (const op of ['request', 'grant', 'before', 'after', 'confirm', 'steer', 'bind', 'finish', 'fail', 'cancel']) {
    assert.ok(total.ok[op] > 0, `the generator never successfully exercised ${op}`)
  }
  for (const code of ['MISSION_APPROVAL_REQUIRED', 'MISSION_APPROVAL_STALE', 'MISSION_STALE',
    'MISSION_TARGET_CHANGED', 'MISSION_TERMINAL', 'MISSION_NOT_STEERABLE', 'MISSION_NOT_TASK']) {
    assert.ok(total.errors[code] > 0, `the generator never observed rejection ${code}`)
  }
  for (const status of ['active', 'paused', 'completed', 'failed', 'cancelled']) {
    assert.ok(total.statuses[status] > 0, `the generator never observed status ${status}`)
  }
})

// ---------------------------------------------------------------------------
// Focused property assertions. These are separate from the seeded sweep so a
// contract violation has a minimal trace instead of only a random seed.
// ---------------------------------------------------------------------------

test('PROPERTY: a terminal ledger never labels an unconfirmed transport acknowledgement as acknowledged', () => {
  const failures = []
  for (const [outcome, expectedStatus] of [['unverified', 'paused'], ['dispatched', 'paused'], ['matched', 'completed']]) {
    const mission = actualMission(0x5eedf1, 'task')
    mission.requestApproval(1, { op: 'typeText', button: 'Send' })
    assert.equal(mission.grant(1, { op: 'typeText', button: 'Send' }), true)
    const token = mission.before('typeText', { ...TARGET })
    mission.after(token, { dispatched: true })
    assert.equal(mission.snapshot().ledger.uncertain[0].status, 'acknowledged')
    const result = mission.finish(outcome, { frame: 'terminal-frame' })
    const entries = result.ledger.uncertain.map(item => [item.id, item.status])
    try {
      // A terminal mission rejects confirm(), so an acknowledged transport
      // attempt can never become a receipt and must be left as uncertain.
      assert.equal(result.status, expectedStatus)
      assert.deepEqual(entries, [[token.id, 'uncertain']],
        `${outcome}: expected the unconfirmed acknowledgement to be downgraded, got ${JSON.stringify(entries)}`)
      assert.equal(result.ledger.confirmed.filter(item => item.method === 'typeText').length, 0)
      assert.equal(result.ledger.confirmed.filter(item => item.method === 'goal').length, outcome === 'matched' ? 1 : 0)
    } catch (error) {
      failures.push(`${outcome}: ${error.message}`)
    }
    assert.throws(() => mission.confirm(1), error => error?.code === 'MISSION_TERMINAL')
    mission.after(token, { dispatched: false })
    assert.deepEqual(mission.snapshot().ledger.uncertain.map(item => [item.id, item.status]), entries,
      'a late after() must not change the now-terminal ledger')
  }
  assert.deepEqual(failures, [], `terminal acknowledgement invariant failed:\n${failures.join('\n')}`)
})
