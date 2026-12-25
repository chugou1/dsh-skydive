import { randomUUID } from 'node:crypto'

// The wire contract is deliberately small. A runner that does not understand a
// newer major must not fall back to treating the old plan as current.
export const PROTOCOL_VERSION = 1
const MAX_ENTRIES = 32
const READ_ONLY = new Set(['status', 'getCapabilities', 'getApp', 'listApps', 'findApps', 'listWindows', 'getState',
  'getAccessibilityTree', 'screenshot', 'observe', 'history'])

const text = (value, name, max = 4000) => {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${name} must be non-empty text`)
  if (value.length > max) throw new RangeError(`${name} exceeds ${max} characters`)
  return value.trim()
}
const fail = (code, message) => {
  const error = new Error(message)
  error.code = code
  return error
}
const approvalKind = detail => detail?.goal !== undefined ? 'task' : 'action'
const clip = list => list.length > MAX_ENTRIES ? list.slice(-MAX_ENTRIES) : list

// One task-level objective version is independent from the cua_flow plan
// syntax. Mission is synchronous so its transitions can be enumerated without
// timers or desktop I/O. run.js owns the I/O gates around it.
export class Mission {
  constructor(goal, { kind = 'task', id = randomUUID(), session = randomUUID(), now = Date.now } = {}) {
    this.protocol = PROTOCOL_VERSION
    this.id = id
    this.session = session
    this.kind = kind
    this.now = now
    this.version = 1
    this.status = 'active'
    this.createdAt = this.updatedAt = now()
    this.goal = text(goal, 'goal')
    this.target = undefined
    this.approval = undefined
    this.taskGrant = undefined
    this.oneShot = undefined
    this.requireApproval = true
    this.seq = 0
    this.ledger = { confirmed: [], uncertain: [], openQuestions: [] }
    this.outcome = undefined
  }

  snapshot() {
    return structuredClone({
      protocol: this.protocol, id: this.id, session: this.session, kind: this.kind,
      version: this.version, status: this.status, goal: this.goal, target: this.target,
      approval: this.approval && {
        id: this.approval.id, kind: this.approval.kind,
        version: this.approval.version, granted: this.approval.granted,
      },
      ledger: this.ledger, outcome: this.outcome,
      createdAt: this.createdAt, updatedAt: this.updatedAt,
    })
  }

  assertCurrent(version) {
    if (this.status !== 'active') throw fail('MISSION_TERMINAL', 'The task is no longer active')
    if (version !== this.version) throw fail('MISSION_STALE', 'The task goal has changed')
  }

  // Adding these fields to the approval payload makes the reviewer's decision
  // bound to one objective and target, rather than to a reusable modal.
  review(detail) {
    return {
      ...detail, protocol: this.protocol,
      mission: { id: this.id, version: this.version, kind: this.kind },
      risk: approvalKind(detail),
      target: this.target && { ...this.target },
    }
  }

  bind(target) {
    if (!target?.appHandle || !target?.windowId) throw new TypeError('A bound target needs appHandle and windowId')
    if (this.status !== 'active') throw fail('MISSION_TERMINAL', 'The task is no longer active')
    if (this.target && (target.appHandle !== this.target.appHandle || target.windowId !== this.target.windowId)) {
      throw fail('MISSION_TARGET_CHANGED', 'The task is bound to another target; start a new task')
    }
    this.target = { appHandle: target.appHandle, windowId: target.windowId }
    this.updatedAt = this.now()
  }

  requestApproval(version, detail) {
    this.assertCurrent(version)
    const kind = approvalKind(detail)
    if (kind === 'task' && this.kind !== 'task') throw fail('MISSION_NOT_TASK', 'Only a task has an objective approval')
    this.oneShot = undefined
    this.approval = {
      id: randomUUID(), kind, version, granted: false,
      target: this.target && { ...this.target }, updatedAt: this.now(),
    }
    this.updatedAt = this.now()
    return this.snapshot().approval
  }

  grant(version, detail) {
    const approval = this.approval
    if (!approval || approval.version !== version || approval.kind !== approvalKind(detail)) {
      throw fail('MISSION_APPROVAL_STALE', 'Approval does not belong to the current task version')
    }
    this.assertCurrent(version)
    if (this.target && (approval.target?.appHandle !== this.target.appHandle ||
        approval.target?.windowId !== this.target.windowId)) {
      this.approval = undefined
      throw fail('MISSION_TARGET_CHANGED', 'The approved target is no longer current')
    }
    if (approval.kind === 'task') {
      this.taskGrant = { version, target: { ...approval.target } }
      approval.granted = true
    } else {
      // An action approval covers exactly the next input. Keep it outside the
      // pending slot so a task grant remains available to later plan steps.
      this.approval = undefined
      this.oneShot = { ...approval, granted: true }
    }
    this.updatedAt = this.now()
    return true
  }

  // run() marks whether the resolved step needs approval. Ordinary typing and
  // navigation in an authorized plan do not inherit a reusable approval; an
  // unmarked direct mutation fails closed.
  setApprovalRequirement(required) {
    this.requireApproval = Boolean(required)
  }

  // Called immediately before the transport receives a method. Do not call
  // before approval, surface reads, or target admission.
  before(method, params = {}) {
    if (this.status !== 'active') throw fail('MISSION_TERMINAL', 'The task is no longer active; no input was sent')
    if (this.approval && this.approval.version !== this.version) {
      this.approval = undefined
      throw fail('MISSION_APPROVAL_STALE', 'Approval belongs to a superseded goal; no input was sent')
    }
    if (this.target) {
      if (params.appHandle !== undefined && params.appHandle !== this.target.appHandle) {
        throw fail('MISSION_TARGET_CHANGED', 'The call targets another application; no input was sent')
      }
      if (params.windowId !== undefined && params.windowId !== this.target.windowId) {
        throw fail('MISSION_TARGET_CHANGED', 'The call targets another window; no input was sent')
      }
    }
    if (READ_ONLY.has(method)) return
    const granted = this.approval?.granted && this.approval.version === this.version
    const taskGranted = this.taskGrant?.version === this.version &&
      this.taskGrant.target?.appHandle === this.target?.appHandle &&
      this.taskGrant.target?.windowId === this.target?.windowId
    const proof = granted ? this.approval : taskGranted ? this.taskGrant : this.oneShot
    if (!proof && this.requireApproval) {
      throw fail('MISSION_APPROVAL_REQUIRED', 'No current approval covers this input; nothing was dispatched')
    }
    if (proof && (proof.version !== this.version || proof.target?.appHandle !== this.target?.appHandle ||
        proof.target?.windowId !== this.target?.windowId)) {
      this.approval = undefined
      this.taskGrant = undefined
      this.oneShot = undefined
      throw fail('MISSION_APPROVAL_STALE', 'Approval does not cover the current goal and target; nothing was dispatched')
    }
    this.oneShot = undefined
    this.requireApproval = true
    const token = { id: ++this.seq, method, version: this.version, status: 'inflight', at: this.now() }
    this.ledger.uncertain = clip([...this.ledger.uncertain, token])
    this.updatedAt = token.at
    return token
  }

  // The transport's acknowledgement is not desktop verification. An error,
  // an ambiguous ack, or a reply from another version stays unresolved.
  after(token, result, error) {
    if (!token || this.status !== 'active') return
    const entry = this.ledger.uncertain.find(item => item.id === token.id && item.version === token.version)
    if (!entry) return
    entry.status = error || token.version !== this.version || result?.dispatched !== true
      ? 'uncertain' : 'acknowledged'
    entry.settledAt = this.now()
    this.updatedAt = entry.settledAt
  }

  // Only a matching fresh observation/verified field may move acknowledged
  // inputs into receipts. In-flight or uncertain calls are never swept in.
  confirm(version, evidence = {}) {
    this.assertCurrent(version)
    const verified = this.ledger.uncertain.filter(item => item.version === version && item.status === 'acknowledged')
    if (!verified.length) return 0
    const ids = new Set(verified.map(item => item.id))
    this.ledger.uncertain = this.ledger.uncertain.filter(item => !(item.version === version && ids.has(item.id)))
    this.ledger.confirmed = clip([...this.ledger.confirmed, ...verified.map(item => ({
      id: item.id, method: item.method, version: item.version,
      verification: evidence.kind ?? 'fresh-read', status: evidence.status ?? 'matched',
      frame: evidence.frame, at: this.now(),
    }))])
    this.updatedAt = this.now()
    return verified.length
  }

  steer(goal) {
    if (this.status !== 'active') throw fail('MISSION_TERMINAL', 'No active task to steer; late instruction ignored')
    if (this.kind !== 'task') throw fail('MISSION_NOT_STEERABLE', 'Only an active task can be steered')
    const next = text(goal, 'goal')
    for (const item of this.ledger.uncertain) {
      if (item.status === 'acknowledged') item.status = 'uncertain'
    }
    this.version++
    this.goal = next
    this.approval = undefined
    this.taskGrant = undefined
    this.oneShot = undefined
    this.outcome = undefined
    // A step-level exemption belonged to the old plan, never to this goal.
    this.requireApproval = true
    this.updatedAt = this.now()
    return this.snapshot()
  }

  // A state that needs the model/user again is paused, not completed. Late
  // messages cannot wake it or reuse the old approval.
  finish(resultStatus, evidence = {}) {
    if (this.status !== 'active') return this.snapshot()
    // A transport acknowledgement can precede readback failure. Only a
    // postcondition matched against fresh observation completes the goal.
    for (const item of this.ledger.uncertain) {
      if (item.status === 'inflight' || item.status === 'acknowledged') item.status = 'uncertain'
    }
    const completed = resultStatus === 'matched'
    this.status = completed ? 'completed' : 'paused'
    this.approval = undefined
    this.taskGrant = undefined
    this.oneShot = undefined
    this.outcome = {
      status: resultStatus, frame: evidence.frame, at: this.now(),
    }
    if (completed) {
      this.ledger.confirmed = clip([...this.ledger.confirmed, {
        id: ++this.seq, method: 'goal', version: this.version,
        verification: evidence.kind ?? 'postcondition', status: resultStatus,
        frame: evidence.frame, at: this.outcome.at,
      }])
    }
    this.updatedAt = this.outcome.at
    return this.snapshot()
  }

  fail(error, { aborted = false } = {}) {
    if (this.status !== 'active') return this.snapshot()
    for (const item of this.ledger.uncertain) {
      if (item.status === 'inflight' || item.status === 'acknowledged') item.status = 'uncertain'
    }
    this.status = aborted ? 'cancelled' : 'failed'
    this.approval = undefined
    this.taskGrant = undefined
    this.oneShot = undefined
    this.outcome = { status: this.status, code: error?.code || error?.name || 'ERROR', at: this.now() }
    this.updatedAt = this.outcome.at
    return this.snapshot()
  }

  cancel() {
    if (this.status !== 'active') return false
    for (const item of this.ledger.uncertain) {
      if (item.status === 'inflight' || item.status === 'acknowledged') item.status = 'uncertain'
    }
    this.status = 'cancelled'
    this.approval = undefined
    this.taskGrant = undefined
    this.oneShot = undefined
    this.outcome = { status: 'cancelled', at: this.now() }
    this.updatedAt = this.outcome.at
    return true
  }
}
