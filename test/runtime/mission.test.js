// Contract tests for the I/O-free Mission state machine. The BFS below is a
// bounded, deterministic exploration of abstract transitions -- not a proof.
// It deliberately uses only the public transition methods, plus read-only
// inspection of the private grant slots for the grant-consistency invariants.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mission, PROTOCOL_VERSION } from '../../src/runtime/mission.js'

const TARGET = Object.freeze({ appHandle: 'app-alpha', windowId: 'win-1' })
const OTHER_APP = Object.freeze({ appHandle: 'app-beta', windowId: 'win-1' })
const OTHER_WINDOW = Object.freeze({ appHandle: 'app-alpha', windowId: 'win-2' })
const TASK = Object.freeze({ goal: 'Finish the report' })
const ACT = Object.freeze({ op: 'click', button: 'Save' })

function task(options = {}) {
  const m = new Mission('Original goal', { kind: 'task', id: 'mission-1', session: 'session-1', now: () => 100, ...options })
  m.bind({ ...TARGET })
  return m
}

function approveTask(m, version = m.version) {
  m.requestApproval(version, TASK)
  return m.grant(version, TASK)
}

function approveAction(m, version = m.version) {
  m.requestApproval(version, ACT)
  return m.grant(version, ACT)
}

function expectCode(code, fn) {
  let result
  let threw = false
  try {
    result = fn()
  } catch (error) {
    threw = true
    assert.equal(error?.code, code, `expected ${code}, got ${error?.code ?? error}`)
    return error
  }
  assert.fail(`expected ${code}, but the call ${threw ? 'threw' : `returned ${JSON.stringify(result)}`}`)
}

test('constructor and snapshot expose the wire contract without the private grant slots', () => {
  let clock = 10
  const m = new Mission('  Ship it  ', { kind: 'task', id: 'm-1', session: 's-1', now: () => clock })
  assert.equal(PROTOCOL_VERSION, 1)
  assert.equal(m.protocol, PROTOCOL_VERSION)
  const s = m.snapshot()
  assert.deepEqual(s, {
    protocol: 1, id: 'm-1', session: 's-1', kind: 'task', version: 1, status: 'active', goal: 'Ship it',
    target: undefined, approval: undefined,
    ledger: { confirmed: [], uncertain: [], openQuestions: [] }, outcome: undefined,
    createdAt: 10, updatedAt: 10,
  })
  for (const key of ['taskGrant', 'oneShot', 'requireApproval', 'seq', 'now', 'debug']) {
    assert.equal(key in s, false, `${key} is not part of the wire snapshot`)
  }
  assert.equal(m.requireApproval, true)
  assert.equal(m.seq, 0)
  assert.notEqual(m.ledger, s.ledger)
  assert.notEqual(m.ledger.confirmed, s.ledger.confirmed)
  clock = 20
  assert.equal(new Mission('Later', { now: () => clock }).createdAt, 20)
  assert.throws(() => new Mission('   '), TypeError)
  assert.equal(new Mission('x'.repeat(4000)).goal.length, 4000)
  assert.throws(() => new Mission('x'.repeat(4001)), RangeError)
})

test('review() binds the approval payload to protocol, mission, version, kind and target', () => {
  const m = task()
  const detail = {
    op: 'act', goal: 'task-level approval', risk: 'spoofed', protocol: 99,
    mission: { id: 'spoofed', version: 99 }, target: { ...OTHER_WINDOW }, extra: 'kept',
  }
  const r = m.review(detail)
  assert.deepEqual(r, {
    ...detail, protocol: PROTOCOL_VERSION, mission: { id: 'mission-1', version: 1, kind: 'task' },
    risk: 'task', target: TARGET,
  })
  assert.equal(detail.risk, 'spoofed', 'caller detail is not rewritten')
  assert.deepEqual(detail.target, OTHER_WINDOW)
  assert.deepEqual(m.review({ op: 'act' }), {
    op: 'act', protocol: PROTOCOL_VERSION, mission: { id: 'mission-1', version: 1, kind: 'task' },
    risk: 'action', target: TARGET,
  })
  m.steer('Next goal')
  assert.deepEqual(m.review({ op: 'act' }).mission, { id: 'mission-1', version: 2, kind: 'task' })
})

test('bind() requires both target handles, copies the target, and refuses a different one', () => {
  const m = new Mission('Task')
  assert.throws(() => m.bind(undefined), TypeError)
  assert.throws(() => m.bind({}), TypeError)
  assert.throws(() => m.bind({ appHandle: 'app-alpha' }), TypeError)
  const source = { ...TARGET, extra: 'must not be copied' }
  m.bind(source)
  assert.deepEqual(m.target, TARGET)
  assert.notEqual(m.target, source)
  assert.equal('extra' in m.target, false)
  m.bind({ ...TARGET })
  assert.deepEqual(m.target, TARGET)
  expectCode('MISSION_TARGET_CHANGED', () => m.bind(OTHER_APP))
  expectCode('MISSION_TARGET_CHANGED', () => m.bind(OTHER_WINDOW))
  assert.deepEqual(m.target, TARGET)
})

test('an action approval is one-shot; read-only calls and rejected targets do not consume it', () => {
  const m = task()
  expectCode('MISSION_APPROVAL_REQUIRED', () => m.before('click', { ...TARGET }))
  assert.equal(m.before('observe', { ...TARGET }), undefined)
  assert.deepEqual(m.snapshot().ledger.uncertain, [])
  assert.equal(m.seq, 0)

  const requested = m.requestApproval(1, ACT)
  assert.equal(requested.kind, 'action')
  assert.equal(requested.version, 1)
  assert.equal(requested.granted, false)
  assert.equal(typeof requested.id, 'string')
  assert.equal(m.grant(1, ACT), true)
  assert.equal(m.snapshot().approval, undefined, 'a granted action leaves the pending slot')
  assert.equal(m.oneShot.granted, true)
  assert.equal(m.oneShot.kind, 'action')
  assert.equal(m.oneShot.version, 1)
  expectCode('MISSION_APPROVAL_STALE', () => m.grant(1, ACT))

  for (const method of ['observe', 'getState', 'screenshot', 'status', 'listWindows']) {
    assert.equal(m.before(method, { ...TARGET }), undefined, `${method} is read-only`)
  }
  expectCode('MISSION_TARGET_CHANGED', () => m.before('observe', { ...OTHER_APP }))
  assert.deepEqual(m.snapshot().ledger.uncertain, [], 'read-only and rejected calls create no token')
  assert.equal(m.seq, 0)
  assert.equal(m.oneShot.granted, true)

  expectCode('MISSION_TARGET_CHANGED', () => m.before('click', { ...TARGET, windowId: OTHER_WINDOW.windowId }))
  expectCode('MISSION_TARGET_CHANGED', () => m.before('click', { ...TARGET, appHandle: OTHER_APP.appHandle }))
  assert.deepEqual(m.snapshot().ledger.uncertain, [])
  assert.equal(m.oneShot.granted, true, 'rejected target did not spend the approval')

  const token = m.before('click', { ...TARGET })
  assert.deepEqual(token, { id: 1, method: 'click', version: 1, status: 'inflight', at: 100 })
  assert.equal(m.oneShot, undefined)
  assert.equal(m.requireApproval, true)
  assert.deepEqual(m.snapshot().ledger.uncertain, [token])
  assert.equal(m.seq, 1)
  expectCode('MISSION_APPROVAL_REQUIRED', () => m.before('click', { ...TARGET }))
  assert.equal(m.before('observe', { ...TARGET }), undefined)
  assert.equal(m.snapshot().ledger.uncertain.length, 1, 'second mutation created no token')
})

test('setApprovalRequirement(false) exempts one actual input and then fails closed again', () => {
  const m = task()
  m.setApprovalRequirement(false)
  assert.equal(m.requireApproval, false)
  assert.equal(m.before('observe', { ...TARGET }), undefined, 'a read neither consumes nor resets the next-step exemption')
  assert.equal(m.requireApproval, false)
  const first = m.before('typeText', { ...TARGET })
  assert.equal(first.id, 1)
  assert.equal(first.version, 1)
  assert.equal(m.requireApproval, true)
  expectCode('MISSION_APPROVAL_REQUIRED', () => m.before('typeText', { ...TARGET }))
  m.setApprovalRequirement(false)
  const second = m.before('pressKey', { ...TARGET })
  assert.equal(second.id, 2)
  assert.equal(m.requireApproval, true)
  expectCode('MISSION_APPROVAL_REQUIRED', () => m.before('pressKey', { ...TARGET }))
  assert.deepEqual(m.snapshot().ledger.uncertain.map(e => e.id), [1, 2])
})

test('a task approval authorizes several same-version steps and never a different target', () => {
  const m = task()
  const requested = m.requestApproval(1, TASK)
  assert.equal(requested.kind, 'task')
  assert.equal(requested.granted, false)
  assert.equal(m.grant(1, TASK), true)
  assert.equal(m.snapshot().approval.granted, true)
  assert.equal(m.snapshot().approval.kind, 'task')
  assert.equal(m.snapshot().approval.version, 1)
  assert.equal(m.taskGrant.granted, undefined)
  assert.equal(m.taskGrant.version, 1)
  assert.deepEqual(m.taskGrant.target, TARGET)

  const a = m.before('click', { ...TARGET })
  const b = m.before('typeText', { ...TARGET })
  assert.deepEqual([a.id, b.id], [1, 2])
  assert.deepEqual([a.version, b.version], [1, 1])
  assert.equal(m.requireApproval, true)
  assert.equal(m.snapshot().approval.granted, true)
  assert.equal(m.taskGrant.version, 1)
  m.bind({ ...TARGET })
  const c = m.before('pressKey', { ...TARGET })
  assert.equal(c.id, 3)
  expectCode('MISSION_TARGET_CHANGED', () => m.before('pressKey', { ...OTHER_WINDOW }))
  expectCode('MISSION_TARGET_CHANGED', () => m.before('pressKey', { ...OTHER_APP }))
  assert.deepEqual(m.snapshot().ledger.uncertain.map(e => e.id), [1, 2, 3])
  assert.equal(m.taskGrant.version, 1)
  const d = m.before('typeText', { ...TARGET })
  assert.equal(d.version, 1, 'the task grant still works after the rejected calls')
  assert.equal(m.before('getState', { ...TARGET }), undefined)
  assert.equal(m.snapshot().ledger.uncertain.length, 4)
})

test('wrong version, wrong kind and non-task objective approvals are rejected without side effects', () => {
  const op = new Mission('Inspect', { kind: 'operation', now: () => 100 })
  op.bind({ ...TARGET })
  expectCode('MISSION_NOT_TASK', () => op.requestApproval(1, TASK))
  assert.equal(op.approval, undefined)
  const pending = op.requestApproval(1, ACT)
  expectCode('MISSION_STALE', () => op.requestApproval(2, ACT))
  assert.deepEqual(op.snapshot().approval, pending, 'stale request did not replace the pending prompt')
  expectCode('MISSION_APPROVAL_STALE', () => op.grant(2, ACT))
  expectCode('MISSION_APPROVAL_STALE', () => op.grant(1, TASK))
  assert.deepEqual(op.snapshot().approval, pending, 'wrong grants did not consume the pending prompt')
  assert.equal(op.grant(1, ACT), true)
  assert.equal(op.oneShot.version, 1)
  expectCode('MISSION_APPROVAL_STALE', () => op.grant(1, ACT))
  expectCode('MISSION_STALE', () => op.requestApproval(2, ACT))
  assert.equal(op.oneShot.version, 1, 'a stale request does not clear the already granted one-shot')
  assert.equal(op.before('click', { ...TARGET }).version, 1)

  const m = task()
  m.requestApproval(1, TASK)
  expectCode('MISSION_APPROVAL_STALE', () => m.grant(1, ACT))
  assert.equal(m.snapshot().approval.granted, false)
  assert.equal(m.grant(1, TASK), true)
  expectCode('MISSION_STALE', () => m.requestApproval(2, TASK))
  expectCode('MISSION_APPROVAL_STALE', () => m.grant(9, TASK))
})

test('steer() increments the version and invalidates task, action and pending grants', () => {
  const m = task()
  approveTask(m)
  const acknowledged = m.before('click', { ...TARGET })
  m.after(acknowledged, { dispatched: true })
  const uncertain = m.before('typeText', { ...TARGET })
  m.after(uncertain, { dispatched: false })
  const inflight = m.before('pressKey', { ...TARGET })
  approveAction(m)
  assert.equal(m.taskGrant.version, 1)
  assert.equal(m.oneShot.version, 1)

  const s = m.steer('  Replacement goal  ')
  assert.equal(s.version, 2)
  assert.equal(s.goal, 'Replacement goal')
  assert.equal(s.status, 'active')
  assert.equal(s.approval, undefined)
  assert.equal(m.approval, undefined)
  assert.equal(m.taskGrant, undefined)
  assert.equal(m.oneShot, undefined)
  assert.deepEqual(s.ledger.uncertain.map(e => [e.id, e.status]), [[1, 'uncertain'], [2, 'uncertain'], [3, 'inflight']])
  assert.deepEqual(s, m.snapshot())
  assert.equal(m.requireApproval, true)

  expectCode('MISSION_APPROVAL_STALE', () => m.grant(1, TASK))
  expectCode('MISSION_STALE', () => m.requestApproval(1, ACT))
  expectCode('MISSION_STALE', () => m.confirm(1))
  m.after(acknowledged, { dispatched: true })
  m.after(inflight, { dispatched: true })
  assert.deepEqual(m.snapshot().ledger.uncertain.map(e => e.status), ['uncertain', 'uncertain', 'uncertain'])
  assert.equal(m.snapshot().ledger.uncertain[2].status, 'uncertain', 'even a positive old-version ack is not an acknowledgement')
  assert.deepEqual(m.snapshot().ledger.confirmed, [])
  assert.equal(m.after({ id: inflight.id, version: 1 }, { dispatched: true }), undefined)
  expectCode('MISSION_APPROVAL_REQUIRED', () => m.before('click', { ...TARGET }))
  assert.equal(m.snapshot().ledger.uncertain.length, 3)

  approveTask(m, 2)
  const fresh = m.before('click', { ...TARGET })
  assert.equal(fresh.version, 2)
  assert.equal(fresh.id, 4)
  assert.equal(m.review(ACT).mission.version, 2)

  const pending = task()
  pending.requestApproval(1, ACT)
  pending.steer('Next')
  assert.equal(pending.approval, undefined)
  expectCode('MISSION_APPROVAL_STALE', () => pending.grant(1, ACT))

  const oneShot = task()
  approveAction(oneShot)
  oneShot.steer('Next')
  assert.equal(oneShot.oneShot, undefined)
  expectCode('MISSION_APPROVAL_REQUIRED', () => oneShot.before('click', { ...TARGET }))
})

test('steer() rejects invalid goals without mutation and rejects non-task missions without spending grants', () => {
  const m = task()
  approveTask(m)
  const token = m.before('click', { ...TARGET })
  m.after(token, { dispatched: true })
  const before = m.snapshot()
  assert.throws(() => m.steer('   '), TypeError)
  assert.throws(() => m.steer('x'.repeat(4001)), RangeError)
  assert.deepEqual(m.snapshot(), before)
  assert.equal(m.version, 1)
  assert.equal(m.taskGrant.version, 1)
  assert.equal(m.ledger.uncertain[0].status, 'acknowledged')

  const op = new Mission('Inspect', { kind: 'operation', now: () => 100 })
  op.bind({ ...TARGET })
  approveAction(op)
  const untouched = op.snapshot()
  expectCode('MISSION_NOT_STEERABLE', () => op.steer('Try to change the goal'))
  assert.equal(op.version, 1)
  assert.equal(op.goal, 'Inspect')
  assert.deepEqual(op.snapshot(), untouched)
  assert.equal(op.oneShot.version, 1)
  assert.equal(op.before('click', { ...TARGET }).version, 1, 'the rejected steer did not spend the one-shot')
})

test('after(): only dispatched===true acknowledges, every other result stays unresolved, and no receipt is created', () => {
  const m = task()
  approveTask(m)
  const tokens = Array.from({ length: 6 }, () => m.before('click', { ...TARGET }))
  m.after(tokens[0], { dispatched: true })
  m.after(tokens[1], { dispatched: false })
  m.after(tokens[2])
  m.after(tokens[3], { dispatched: 'true' })
  m.after(tokens[4], { dispatched: true }, Object.assign(new Error('transport failed'), { code: 'E_TRANSPORT' }))
  m.after(tokens[5], { dispatched: true })
  let s = m.snapshot()
  assert.deepEqual(s.ledger.uncertain.map(e => [e.id, e.status]), [
    [1, 'acknowledged'], [2, 'uncertain'], [3, 'uncertain'], [4, 'uncertain'], [5, 'uncertain'], [6, 'acknowledged'],
  ])
  for (const entry of s.ledger.uncertain) assert.equal(entry.settledAt, 100)
  assert.deepEqual(s.ledger.confirmed, [], 'five or six positive acks still do not create a receipt')
  assert.equal(s.status, 'active')
  assert.equal(s.version, 1)

  const frozen = m.snapshot()
  m.after(undefined, { dispatched: true })
  m.after(null, { dispatched: true })
  m.after({ id: 999, version: 1 }, { dispatched: true })
  m.after(tokens[5], { dispatched: true, error: 'not a real error object' })
  assert.deepEqual(m.snapshot(), frozen, 'absent and unknown tokens are ignored')
})

test('confirm() upgrades only matching-version acknowledgements and preserves in-flight/uncertain entries', () => {
  const m = task()
  approveTask(m, 1)
  const oldAcknowledged = m.before('click', { ...TARGET })
  m.after(oldAcknowledged, { dispatched: true })
  const oldInflight = m.before('typeText', { ...TARGET })
  assert.deepEqual(m.steer('Second goal').ledger.uncertain.map(e => [e.id, e.status]), [[1, 'uncertain'], [2, 'inflight']])
  approveTask(m, 2)
  const ack1 = m.before('click', { ...TARGET })
  m.after(ack1, { dispatched: true })
  const uncertain = m.before('typeText', { ...TARGET })
  m.after(uncertain, { dispatched: false })
  const inflight = m.before('pressKey', { ...TARGET })
  const ack2 = m.before('click', { ...TARGET })
  m.after(ack2, { dispatched: true })
  assert.deepEqual([oldAcknowledged.id, oldInflight.id, ack1.id, uncertain.id, inflight.id, ack2.id], [1, 2, 3, 4, 5, 6])

  const before = m.snapshot()
  expectCode('MISSION_STALE', () => m.confirm(1, { kind: 'readback', status: 'matched' }))
  expectCode('MISSION_STALE', () => m.confirm(3))
  assert.deepEqual(m.snapshot(), before, 'stale confirms leave every entry alone')

  const evidence = { kind: 'readback', status: 'matched', frame: 'frame-7' }
  assert.equal(m.confirm(2, evidence), 2)
  const s = m.snapshot()
  assert.deepEqual(s.ledger.uncertain.map(e => [e.id, e.status]), [[1, 'uncertain'], [2, 'inflight'], [4, 'uncertain'], [5, 'inflight']])
  assert.deepEqual(s.ledger.confirmed, [
    { id: 3, method: 'click', version: 2, verification: 'readback', status: 'matched', frame: 'frame-7', at: 100 },
    { id: 6, method: 'click', version: 2, verification: 'readback', status: 'matched', frame: 'frame-7', at: 100 },
  ])
  assert.equal(m.confirm(2), 0, 'confirming an already-confirmed version upgrades nothing')
  assert.deepEqual(m.snapshot(), s)
  m.after(ack1, { dispatched: false })
  assert.deepEqual(m.snapshot(), s, 'a confirmed token cannot be changed by a later ack')

  const simple = task()
  approveTask(simple)
  const token = simple.before('click', { ...TARGET })
  simple.after(token, { dispatched: true })
  assert.equal(simple.confirm(1), 1)
  assert.deepEqual(simple.snapshot().ledger.confirmed, [
    { id: 1, method: 'click', version: 1, verification: 'fresh-read', status: 'matched', frame: undefined, at: 100 },
  ])
})

test("finish('matched') completes with a goal receipt, revokes grants and freezes the terminal state", () => {
  const m = task()
  approveTask(m)
  const token = m.before('click', { ...TARGET })
  m.after(token, { dispatched: true })
  assert.equal(m.confirm(1), 1)
  const s = m.finish('matched', { frame: 'frame-final', kind: 'task-goal' })
  assert.equal(s.status, 'completed')
  assert.deepEqual(s.outcome, { status: 'matched', frame: 'frame-final', at: 100 })
  assert.equal(s.approval, undefined)
  assert.equal(m.taskGrant, undefined)
  assert.equal(m.oneShot, undefined)
  assert.deepEqual(s.ledger.uncertain, [])
  assert.deepEqual(s.ledger.confirmed, [
    { id: 1, method: 'click', version: 1, verification: 'fresh-read', status: 'matched', frame: undefined, at: 100 },
    { id: 2, method: 'goal', version: 1, verification: 'task-goal', status: 'matched', frame: 'frame-final', at: 100 },
  ])
  assert.deepEqual(s, m.snapshot())
  const frozen = m.snapshot()

  for (const method of ['observe', 'click']) expectCode('MISSION_TERMINAL', () => m.before(method, { ...TARGET }))
  expectCode('MISSION_TERMINAL', () => m.steer('Another goal'))
  expectCode('MISSION_TERMINAL', () => m.bind({ ...TARGET }))
  expectCode('MISSION_TERMINAL', () => m.confirm(1))
  expectCode('MISSION_TERMINAL', () => m.requestApproval(1, TASK))
  expectCode('MISSION_APPROVAL_STALE', () => m.grant(1, TASK))
  assert.deepEqual(m.finish('matched'), frozen)
  assert.deepEqual(m.finish('unverified'), frozen)
  assert.deepEqual(m.fail(Object.assign(new Error('late'), { code: 'E_LATE' })), frozen)
  assert.equal(m.cancel(), false)
  m.after(token, { dispatched: false })
  assert.deepEqual(m.snapshot(), frozen, 'a confirmed token is not reopened by a later ack')

  const defaults = task()
  approveTask(defaults)
  const finished = defaults.finish('matched')
  assert.deepEqual(finished.outcome, { status: 'matched', frame: undefined, at: 100 })
  assert.deepEqual(finished.ledger.confirmed, [
    { id: 1, method: 'goal', version: 1, verification: 'postcondition', status: 'matched', frame: undefined, at: 100 },
  ])
})

test('finish with a non-verified outcome pauses without a goal receipt and is terminal', () => {
  for (const status of ['unverified', 'timeout', 'no-progress', 'observed', 'value-mismatch', 'expectation-failed']) {
    const m = task()
    approveTask(m)
    const token = m.before('click', { ...TARGET })
    m.after(token, { dispatched: true })
    const s = m.finish(status, { frame: 'frame-old', kind: 'task-goal' })
    assert.equal(s.status, 'paused', status)
    assert.deepEqual(s.outcome, { status, frame: 'frame-old', at: 100 })
    assert.deepEqual(s.ledger.confirmed, [], `${status} must not add a goal receipt`)
    assert.deepEqual(s.ledger.uncertain.map(e => e.id), [1], 'an acknowledged input remains unresolved, not confirmed')
    assert.equal(s.approval, undefined)
    assert.equal(m.taskGrant, undefined)
    assert.equal(m.oneShot, undefined)
    const frozen = m.snapshot()
    expectCode('MISSION_TERMINAL', () => m.before('observe', { ...TARGET }))
    expectCode('MISSION_TERMINAL', () => m.steer('Continue'))
    expectCode('MISSION_TERMINAL', () => m.confirm(1))
    expectCode('MISSION_TERMINAL', () => m.bind({ ...TARGET }))
    assert.deepEqual(m.finish('matched'), frozen, 'a later finish cannot promote a paused mission')
    assert.deepEqual(m.fail(Object.assign(new Error('late'), { code: 'E_LATE' })), frozen)
    assert.equal(m.cancel(), false)
  }
})

test('fail() is terminal, revokes every grant, and downgrades acknowledged and in-flight inputs to uncertain', () => {
  const m = task()
  approveTask(m)
  const acknowledged = m.before('click', { ...TARGET })
  m.after(acknowledged, { dispatched: true })
  const uncertain = m.before('typeText', { ...TARGET })
  m.after(uncertain, { dispatched: false })
  const inflight = m.before('pressKey', { ...TARGET })
  approveAction(m)
  assert.equal(m.oneShot.version, 1)

  const s = m.fail(Object.assign(new Error('driver crashed'), { code: 'E_DRIVER' }))
  assert.equal(s.status, 'failed')
  assert.deepEqual(s.outcome, { status: 'failed', code: 'E_DRIVER', at: 100 })
  assert.equal(s.approval, undefined)
  assert.equal(m.taskGrant, undefined)
  assert.equal(m.oneShot, undefined)
  assert.deepEqual(s.ledger.uncertain.map(e => [e.id, e.status]), [[1, 'uncertain'], [2, 'uncertain'], [3, 'uncertain']])
  assert.deepEqual(s.ledger.confirmed, [])
  assert.deepEqual(s, m.snapshot())
  const frozen = m.snapshot()

  for (const method of ['observe', 'click']) expectCode('MISSION_TERMINAL', () => m.before(method, { ...TARGET }))
  expectCode('MISSION_TERMINAL', () => m.steer('Again'))
  expectCode('MISSION_TERMINAL', () => m.bind({ ...TARGET }))
  expectCode('MISSION_TERMINAL', () => m.confirm(1))
  expectCode('MISSION_TERMINAL', () => m.requestApproval(1, TASK))
  expectCode('MISSION_APPROVAL_STALE', () => m.grant(1, ACT))
  assert.equal(m.cancel(), false)
  assert.deepEqual(m.fail(new Error('second failure')), frozen)
  assert.deepEqual(m.finish('matched'), frozen)
  m.after(inflight, { dispatched: false })
  assert.equal(m.snapshot().status, 'failed')
  assert.equal(m.snapshot().ledger.uncertain.find(e => e.id === inflight.id).status, 'uncertain')
  assert.deepEqual(m.snapshot().ledger.confirmed, frozen.ledger.confirmed)
})

test('fail() derives a fallback outcome code and aborted execution uses the cancelled terminal status', () => {
  const named = task()
  const s = named.fail(new TypeError('bad input'))
  assert.equal(s.status, 'failed')
  assert.deepEqual(s.outcome, { status: 'failed', code: 'TypeError', at: 100 })
  const anonymous = task()
  assert.equal(anonymous.fail().outcome.code, 'ERROR')
  const explicit = task()
  assert.equal(explicit.fail(Object.assign(new Error('x'), { code: 'E_EXPLICIT', name: 'CustomError' })).outcome.code, 'E_EXPLICIT')

  const aborted = task()
  approveTask(aborted)
  const token = aborted.before('click', { ...TARGET })
  const cancelled = aborted.fail(new Error('aborted'), { aborted: true })
  assert.equal(cancelled.status, 'cancelled')
  assert.deepEqual(cancelled.outcome, { status: 'cancelled', code: 'Error', at: 100 })
  assert.deepEqual(cancelled.ledger.uncertain.map(e => [e.id, e.status]), [[token.id, 'uncertain']])
  expectCode('MISSION_TERMINAL', () => aborted.before('click', { ...TARGET }))
  assert.equal(aborted.cancel(), false)
})

test('cancel() downgrades prior acknowledgements, revokes grants, is terminal and returns true only once', () => {
  const m = task()
  approveTask(m)
  const acknowledged = m.before('click', { ...TARGET })
  m.after(acknowledged, { dispatched: true })
  const other = m.before('typeText', { ...TARGET })
  approveAction(m)
  assert.equal(m.oneShot.version, 1)

  assert.equal(m.cancel(), true)
  const s = m.snapshot()
  assert.equal(s.status, 'cancelled')
  assert.deepEqual(s.outcome, { status: 'cancelled', at: 100 })
  assert.equal(s.approval, undefined)
  assert.equal(m.taskGrant, undefined)
  assert.equal(m.oneShot, undefined)
  assert.deepEqual(s.ledger.uncertain.map(e => e.id), [1, 2])
  assert.equal(s.ledger.uncertain[0].status, 'uncertain')
  assert.deepEqual(s.ledger.confirmed, [])
  const frozen = m.snapshot()

  assert.equal(m.cancel(), false)
  assert.deepEqual(m.fail(Object.assign(new Error('late'), { code: 'E_LATE' })), frozen)
  assert.deepEqual(m.finish('matched'), frozen)
  for (const method of ['observe', 'click']) expectCode('MISSION_TERMINAL', () => m.before(method, { ...TARGET }))
  expectCode('MISSION_TERMINAL', () => m.steer('Again'))
  expectCode('MISSION_TERMINAL', () => m.bind({ ...TARGET }))
  expectCode('MISSION_TERMINAL', () => m.confirm(1))
  expectCode('MISSION_TERMINAL', () => m.requestApproval(1, TASK))
  expectCode('MISSION_APPROVAL_STALE', () => m.grant(1, ACT))
  m.after(acknowledged, { dispatched: false })
  assert.deepEqual(m.snapshot(), frozen)
})

test('the unresolved ledger is capped at 32, evicts oldest tokens, and cannot confirm evicted or unknown acks', () => {
  const m = task()
  approveTask(m)
  const tokens = []
  for (let i = 1; i <= 40; i++) {
    const token = m.before('click', { ...TARGET })
    tokens.push(token)
    assert.equal(token.id, i)
    const ids = m.snapshot().ledger.uncertain.map(e => e.id)
    assert.equal(ids.length, Math.min(i, 32))
    assert.equal(ids[0], Math.max(1, i - 31))
    assert.equal(ids.at(-1), i)
    assert.ok(ids.every(id => id > i - 32), 'no token older than the newest 32 survives')
  }
  const capped = m.snapshot()
  assert.deepEqual(capped.ledger.uncertain.map(e => e.id), Array.from({ length: 32 }, (_, k) => k + 9))

  m.after(tokens[0], { dispatched: true })
  assert.deepEqual(m.snapshot(), capped, 'an evicted token cannot re-enter through a late ack')
  assert.equal(m.confirm(1), 0)
  m.after(tokens[39], { dispatched: true })
  assert.equal(m.confirm(1), 1)
  const after = m.snapshot()
  assert.deepEqual(after.ledger.confirmed.map(e => e.id), [40])
  assert.equal(after.ledger.confirmed[0].verification, 'fresh-read')
  assert.equal(after.ledger.confirmed[0].status, 'matched')
  assert.deepEqual(after.ledger.uncertain.map(e => e.id), Array.from({ length: 31 }, (_, k) => k + 9))
  assert.ok(after.ledger.uncertain.every(e => e.status === 'inflight'))
})

test('the confirmed ledger is capped at 32 receipts, including the finish goal receipt', () => {
  const m = task()
  approveTask(m)
  for (let i = 1; i <= 40; i++) {
    const token = m.before('click', { ...TARGET })
    assert.equal(token.id, i)
    m.after(token, { dispatched: true })
    assert.equal(m.confirm(1), 1)
    const s = m.snapshot()
    assert.equal(s.ledger.uncertain.length, 0)
    assert.equal(s.ledger.confirmed.length, Math.min(i, 32))
    assert.equal(s.ledger.confirmed[0].id, Math.max(1, i - 31))
    assert.equal(s.ledger.confirmed.at(-1).id, i)
    assert.ok(s.ledger.confirmed.every(e => e.verification === 'fresh-read'))
  }
  const finished = m.finish('matched')
  assert.equal(m.seq, 41)
  assert.equal(finished.ledger.confirmed.length, 32)
  assert.equal(finished.ledger.confirmed[0].id, 10)
  assert.deepEqual(finished.ledger.confirmed.at(-1), {
    id: 41, method: 'goal', version: 1, verification: 'postcondition', status: 'matched', frame: undefined, at: 100,
  })

  // MAX_ENTRIES applies to each list separately: both can be full together.
  const both = task()
  approveTask(both)
  for (let i = 1; i <= 32; i++) {
    const token = both.before('click', { ...TARGET })
    assert.equal(token.id, i)
    both.after(token, { dispatched: true })
    assert.equal(both.confirm(1), 1)
  }
  for (let i = 33; i <= 72; i++) assert.equal(both.before('click', { ...TARGET }).id, i)
  const s = both.snapshot()
  assert.equal(s.ledger.confirmed.length, 32)
  assert.equal(s.ledger.uncertain.length, 32)
  assert.deepEqual(s.ledger.confirmed.map(e => e.id), Array.from({ length: 32 }, (_, k) => k + 1))
  assert.deepEqual(s.ledger.uncertain.map(e => e.id), Array.from({ length: 32 }, (_, k) => k + 41))
  assert.equal(s.ledger.confirmed.length + s.ledger.uncertain.length, 64)
})

test('snapshots, approval returns and targets are detached from live mission state', () => {
  const m = task()
  approveTask(m)
  const acknowledged = m.before('click', { ...TARGET })
  m.after(acknowledged, { dispatched: true })
  const uncertain = m.before('typeText', { ...TARGET })
  m.after(uncertain, { dispatched: false })
  const inflight = m.before('pressKey', { ...TARGET })
  assert.equal(m.confirm(1), 1)
  const pending = m.requestApproval(1, ACT)

  const original = m.snapshot()
  const view = m.snapshot()
  view.goal = 'tampered'
  view.id = 'tampered'
  view.session = 'tampered'
  view.kind = 'operation'
  view.version = 99
  view.status = 'completed'
  view.protocol = 0
  view.createdAt = -1
  view.updatedAt = -1
  view.target.appHandle = 'evil-app'
  view.target.windowId = 'evil-window'
  view.approval.granted = true
  view.approval.kind = 'task'
  view.approval.version = 99
  view.approval.id = 'evil-approval'
  view.ledger.openQuestions.push('invented?')
  view.ledger.confirmed[0].status = 'hacked'
  view.ledger.confirmed[0].frame = 'evil-frame'
  view.ledger.confirmed.push({ id: 999 })
  view.ledger.uncertain.length = 0
  view.outcome = { status: 'fake' }
  assert.deepEqual(m.snapshot(), original, 'no nested snapshot mutation reached the Mission')
  assert.deepEqual(m.target, TARGET)
  assert.equal(m.approval.granted, false)
  assert.equal(m.approval.kind, 'action')
  assert.equal(m.approval.version, 1)
  assert.equal(m.ledger.confirmed.length, 1)
  assert.equal(m.ledger.uncertain.length, 2)

  pending.granted = true
  pending.kind = 'task'
  pending.version = 99
  pending.id = 'evil-approval'
  assert.equal(m.approval.granted, false, 'requestApproval returned a clone')
  assert.equal(m.approval.kind, 'action')
  assert.equal(m.approval.version, 1)
  assert.notEqual(m.approval.id, 'evil-approval')

  const next = m.steer('Fresh goal')
  assert.equal(m.version, 2)
  assert.equal(next.goal, 'Fresh goal')
  assert.equal(next.approval, undefined)
  assert.equal(m.taskGrant, undefined)
  const live = m.snapshot()
  next.goal = 'tampered return'
  next.target.windowId = 'evil-window'
  next.ledger.uncertain[0].status = 'acknowledged'
  next.ledger.confirmed.length = 0
  assert.deepEqual(m.snapshot(), live, 'the snapshot returned from steer() is detached too')
  assert.equal(m.snapshot().ledger.confirmed.length, 1)
  assert.equal(m.snapshot().ledger.uncertain.find(e => e.id === inflight.id).status, 'inflight')
})

// ---------------------------------------------------------------------------
// Regression tests for defects found while reading and exercising the module.
// Each one states the contract the implementation is expected to meet.
// ---------------------------------------------------------------------------

test('REGRESSION: steering after an unmarked plan step must not inherit its approval exemption', () => {
  const m = task()
  m.setApprovalRequirement(false) // run.js uses false for an ordinary typing/navigation step
  m.steer('Replacement goal')

  let issued
  let thrown
  try {
    issued = m.before('click', { ...TARGET })
  } catch (error) {
    thrown = error
  }
  assert.equal(issued, undefined, `before() must not issue a token for the new goal without fresh approval; it issued ${JSON.stringify(issued)}`)
  assert.equal(thrown?.code, 'MISSION_APPROVAL_REQUIRED')
  assert.equal(m.snapshot().ledger.uncertain.length, 0, 'the rejected input must leave no in-flight token')
})

test("REGRESSION: finish('dispatched') is a transport acknowledgement, not a matched goal", () => {
  const m = task()
  approveTask(m)
  const token = m.before('click', { ...TARGET })
  m.after(token, { dispatched: true })
  const s = m.finish('dispatched', { kind: 'task-goal', frame: 'frame-1' })
  assert.equal(s.status, 'paused', `a dispatched-only result still needs verification; actual status: ${s.status}`)
  assert.equal(s.outcome.status, 'dispatched')
  assert.deepEqual(s.ledger.confirmed, [], 'no goal receipt may be minted from transport acknowledgement alone')
})

test('terminal missions stay frozen on late acknowledgements and cancel resolves in-flight inputs as uncertain', () => {
  let clock = 100
  const m = new Mission('Cancel safely', { now: () => clock })
  m.bind({ ...TARGET })
  m.requestApproval(1, ACT)
  m.grant(1, ACT)
  const input = m.before('click', { ...TARGET })
  assert.equal(m.cancel(), true)
  const frozen = m.snapshot()
  assert.deepEqual(frozen.ledger.uncertain.map(e => [e.id, e.status]), [[input.id, 'uncertain']])
  clock = 200
  m.after(input, { dispatched: true })
  assert.deepEqual(m.snapshot(), frozen, 'late acknowledgements cannot alter a terminal mission or its timestamps')
})

test('review() returns a detached target even when no later snapshot is requested', () => {
  const m = task()
  const reviewed = m.review({ op: 'act' })
  reviewed.target.windowId = 'tampered'
  assert.deepEqual(m.target, TARGET)
})

// ---------------------------------------------------------------------------
// Bounded BFS over abstract action traces. State is canonicalised on observable
// state plus the private grant slots that influence future transitions; random
// approval ids are the only parts omitted. Timestamps are fixed at 100.
// ---------------------------------------------------------------------------

const BFS_MAX_DEPTH = Number(process.env.MISSION_BFS_DEPTH ?? 6)

function freshTask() {
  const m = new Mission('Original goal', { kind: 'task', id: 'mission-1', session: 'session-1', now: () => 100 })
  m.bind({ ...TARGET })
  return m
}

function unresolvedToken(m, which) {
  const list = m.snapshot().ledger.uncertain
  if (!list.length) return undefined
  return { id: which === 'latest' ? list.at(-1).id : list[0].id, version: which === 'latest' ? list.at(-1).version : list[0].version }
}

const bfsFailure = () => Object.assign(new Error('BFS transport error'), { code: 'E_BFS' })
const BFS_ACTIONS = [
  {
    name: 'approve-task',
    run(m) {
      m.requestApproval(m.version, TASK)
      m.grant(m.version, TASK)
    },
  },
  {
    name: 'approve-act',
    run(m) {
      m.requestApproval(m.version, ACT)
      m.grant(m.version, ACT)
    },
  },
  { name: 'deny-act', run(m) { m.requestApproval(m.version, ACT) } },
  { name: 'read', run(m) { return m.before('observe', { ...TARGET }) } },
  { name: 'act', run(m) { return m.before('click', { ...TARGET }) } },
  { name: 'ack-latest-ok', run(m) { return m.after(unresolvedToken(m, 'latest'), { dispatched: true }) } },
  { name: 'ack-oldest-ok', run(m) { return m.after(unresolvedToken(m, 'oldest'), { dispatched: true }) } },
  { name: 'ack-oldest-bad', run(m) { return m.after(unresolvedToken(m, 'oldest'), { dispatched: false }) } },
  { name: 'confirm', run(m) { return m.confirm(m.version, { kind: 'readback', status: 'matched', frame: 'frame-1' }) } },
  { name: 'steer', run(m) { return m.steer('Replacement goal') } },
  { name: 'finish-matched', run(m) { return m.finish('matched', { kind: 'task-goal', frame: 'frame-1' }) } },
  { name: 'finish-unverified', run(m) { return m.finish('unverified', { frame: 'frame-1' }) } },
  { name: 'fail', run(m) { return m.fail(bfsFailure()) } },
  { name: 'cancel', run(m) { return m.cancel() } },
  { name: 'unmarked', run(m) { m.setApprovalRequirement(false) } },
]
const BFS_BY_NAME = new Map(BFS_ACTIONS.map(action => [action.name, action]))

function canonicalState(m) {
  const s = m.snapshot()
  return JSON.stringify({
    protocol: s.protocol,
    kind: s.kind, version: s.version, status: s.status, goal: s.goal,
    target: s.target,
    approval: s.approval && { kind: s.approval.kind, version: s.approval.version, granted: s.approval.granted },
    ledger: s.ledger,
    outcome: s.outcome,
    private: {
      taskGrant: m.taskGrant && { version: m.taskGrant.version, target: m.taskGrant.target },
      oneShot: m.oneShot && { kind: m.oneShot.kind, version: m.oneShot.version, granted: m.oneShot.granted, target: m.oneShot.target },
      // On a terminal mission this flag can no longer change any transition.
      requireApproval: s.status === 'active' ? m.requireApproval : null,
      seq: m.seq,
    },
  })
}

function checkMissionInvariants(m, trace) {
  const where = `[${trace.join(' > ')}]`
  const s = m.snapshot()
  const ok = (value, message) => {
    if (!value) throw new Error(`${where} ${message}`)
  }
  ok(['active', 'paused', 'completed', 'failed', 'cancelled'].includes(s.status), `invalid status ${s.status}`)
  ok(Number.isInteger(s.version) && s.version >= 1, 'version must be a positive integer')
  ok(typeof s.goal === 'string' && s.goal.length > 0 && s.goal === s.goal.trim(), 'goal must be trimmed, non-empty text')
  ok(s.protocol === PROTOCOL_VERSION && s.kind === 'task', 'mission identity changed')
  ok(s.target?.appHandle === TARGET.appHandle && s.target?.windowId === TARGET.windowId, 'bound target drifted')
  for (const list of ['confirmed', 'uncertain', 'openQuestions']) {
    ok(Array.isArray(s.ledger[list]) && s.ledger[list].length <= 32, `${list} exceeds 32 entries (${s.ledger[list]?.length})`)
  }
  ok(s.ledger.openQuestions.length === 0, 'Mission never creates open questions')
  for (const entry of s.ledger.uncertain) {
    ok(['inflight', 'acknowledged', 'uncertain'].includes(entry.status), `unresolved entry has status ${entry.status}`)
    ok(Number.isInteger(entry.id) && entry.id > 0, 'token id must be positive')
    ok(Number.isInteger(entry.version) && entry.version >= 1 && entry.version <= s.version, 'token version out of range')
    ok(entry.settledAt === undefined || entry.settledAt === 100, 'unexpected settledAt')
  }
  for (const entry of s.ledger.confirmed) {
    ok(!['inflight', 'acknowledged', 'uncertain'].includes(entry.status), 'an unresolved entry appears in confirmed')
    ok(Number.isInteger(entry.version) && entry.version >= 1 && entry.version <= s.version, 'receipt version out of range')
    ok(['click', 'goal'].includes(entry.method), `unexpected receipt method ${entry.method}`)
  }
  const ids = [...s.ledger.uncertain, ...s.ledger.confirmed].map(e => e.id)
  ok(new Set(ids).size === ids.length, `ledger ids are not unique: ${ids.join(',')}`)
  ok(s.ledger.uncertain.every(e => e.status !== 'acknowledged' || e.version === s.version), 'a stale-version entry must not remain acknowledged')
  if (s.status === 'active') ok(s.outcome === undefined, 'an active mission must not carry a terminal outcome')
  else ok(s.outcome && typeof s.outcome.status === 'string' && s.outcome.at === 100, 'terminal mission lacks an outcome')

  if (s.approval) {
    ok(['task', 'action'].includes(s.approval.kind), 'approval kind is neither task nor action')
    ok(s.approval.version === s.version, 'pending approval version is not current')
    ok(!s.approval.granted || s.approval.kind === 'task', 'an action approval was left granted in the pending slot')
    ok(m.approval.target?.appHandle === s.target?.appHandle && m.approval.target?.windowId === s.target?.windowId, 'approval target drifted')
    ok(typeof s.approval.id === 'string' && s.approval.id === m.approval.id, 'public approval id is not the pending approval id')
    if (s.approval.granted) ok(m.taskGrant !== undefined, 'granted task approval without a task grant')
  }
  ok(s.approval !== undefined || m.approval === undefined, 'a hidden approval is not visible in the snapshot')
  if (m.taskGrant !== undefined) {
    ok(s.kind === 'task', 'a task grant exists on an operation mission')
    ok(m.taskGrant.version === s.version, 'task grant version drifted')
    ok(m.taskGrant.target?.appHandle === s.target?.appHandle && m.taskGrant.target?.windowId === s.target?.windowId, 'task grant target drifted')
    ok(m.taskGrant.granted === undefined, 'task grant shape drifted')
  }
  if (m.oneShot !== undefined) {
    ok(m.oneShot.kind === 'action' && m.oneShot.granted === true, 'one-shot grant shape drifted')
    ok(m.oneShot.version === s.version, 'one-shot grant version drifted')
    ok(m.oneShot.target?.appHandle === s.target?.appHandle && m.oneShot.target?.windowId === s.target?.windowId, 'one-shot grant target drifted')
  }
  if (s.status !== 'active') {
    ok(s.approval === undefined, 'terminal mission retains a pending approval')
    ok(m.taskGrant === undefined, 'terminal mission retains a task grant')
    ok(m.oneShot === undefined, 'terminal mission retains a one-shot grant')
  }
}

function replayTrace(trace) {
  const m = freshTask()
  for (const name of trace) BFS_BY_NAME.get(name).run(m)
  return m
}

test(`bounded BFS: ${BFS_MAX_DEPTH} steps across ${BFS_ACTIONS.length} abstract actions preserves mission invariants`, () => {
  const started = Date.now()
  const root = freshTask()
  checkMissionInvariants(root, [])
  const rootKey = canonicalState(root)
  const seen = new Set([rootKey])
  let frontier = new Map([[rootKey, []]])
  let applications = 0
  let accepted = 0
  let rejected = 0
  let invariantChecks = 1
  const perDepth = []

  for (let depth = 1; depth <= BFS_MAX_DEPTH; depth++) {
    const next = new Map()
    let edges = 0
    for (const trace of frontier.values()) {
      for (const action of BFS_ACTIONS) {
        const m = replayTrace(trace)
        const previous = m.snapshot()
        const wasTerminal = previous.status !== 'active'
        let error
        try {
          action.run(m)
        } catch (caught) {
          error = caught
          if (typeof caught?.code !== 'string' && !(caught instanceof TypeError) && !(caught instanceof RangeError)) throw caught
        }
        const nextTrace = [...trace, action.name]
        const label = nextTrace.join(' > ')
        applications++
        edges++
        invariantChecks++
        checkMissionInvariants(m, nextTrace)
        const current = m.snapshot()
        if (error) {
          rejected++
          assert.deepEqual(current, previous, `rejected action ${label} must not change public state`)
        } else {
          accepted++
          if (action.name === 'read') assert.deepEqual(current, previous, `read ${label} must not change the mission`)
          if (action.name.startsWith('ack-')) {
            assert.deepEqual(current.ledger.confirmed, previous.ledger.confirmed, `ack ${label} must never confirm anything`)
            assert.equal(current.version, previous.version, `ack ${label} must not change the version`)
            assert.equal(current.status, previous.status, `ack ${label} must not change the status`)
            assert.deepEqual([current.goal, current.target, current.approval, current.ledger.confirmed, current.outcome],
              [previous.goal, previous.target, previous.approval, previous.ledger.confirmed, previous.outcome], `ack ${label} changed more than acknowledgement bookkeeping`)
          }
          if (wasTerminal) {
            assert.deepEqual([current.status, current.version, current.goal, current.target, current.approval, current.taskGrant, current.oneShot, current.ledger.confirmed],
              [previous.status, previous.version, previous.goal, previous.target, previous.approval, previous.taskGrant, previous.oneShot, previous.ledger.confirmed], `action ${label} changed a terminal mission's outcome, goal, version or receipts`)
          }
        }
        const key = canonicalState(m)
        if (!seen.has(key)) {
          seen.add(key)
          next.set(key, nextTrace)
        }
      }
    }
    perDepth.push({ depth, expanded: frontier.size, edges, statesDiscoveredAtThisDepth: next.size, visitedTotal: seen.size })
    frontier = next
    if (!frontier.size) break
  }

  const stats = {
    maxDepth: BFS_MAX_DEPTH, actions: BFS_ACTIONS.length, uniqueStates: seen.size,
    representativeTraces: seen.size, transitionsApplied: applications, accepted, rejected,
    invariantChecks, perDepth, elapsedMs: Date.now() - started,
  }
  console.log(`MISSION_BFS_STATS ${JSON.stringify(stats)}`)
  assert.ok(applications > 0 && seen.size > 1 && rejected > 0, 'the exploration should be non-trivial')
  assert.ok(seen.size <= applications + 1, 'every state except the root comes from one accepted transition')
})
