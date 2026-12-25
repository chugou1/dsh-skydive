// Deterministic read-count comparison for the 0.5.0 task batching path.
// This is a mocked driver, not a UI-automation timing benchmark.
import { run } from '../src/runtime/run.js'

const caps = {
  platform: 'macos', keyboard: ['app'], sessionLocked: false, systemInput: false,
  methods: ['invoke', 'click', 'scroll', 'pressKey', 'typeText', 'paste', 'mouseMove', 'drag', 'setValue', 'selectText'],
}
const output = text => ({ type: 'text-delta', index: 0, text })
const finish = { type: 'finish', reason: { kind: 'stop' } }

function fixture(deferEdits) {
  const calls = []
  let snapshot = 0
  const windows = [{ windowId: 'main', isOnScreen: true }]
  const d = {
    calls, windows,
    focused: 'main', caps: structuredClone(caps), deferEdits,
    tree: '- [1] AXTextField valueWritable=true "Name" = "Old"\n' +
      '- [2] AXTextField valueWritable=true "Email" = "old@example.com"\n' +
      '- [3] AXCheckBox "Notify" = "0"\n- [4] AXButton "Save"',
    async approve() { return true },
    async call(method, params, signal) {
      signal.throwIfAborted()
      calls.push({ method, params })
      switch (method) {
        case 'getCapabilities': return d.caps
        case 'getApp': return { appHandle: 'app' }
        case 'listWindows': return windows
        case 'getState':
          return { appHandle: 'app', windowId: 'main', windows, focusedWindowId: 'main',
            tree: d.tree, snapshotId: String(++snapshot), truncated: false }
        default: {
          if (method === 'setValue' && params.elementId === '1') d.tree = d.tree.replace('"Old"', JSON.stringify(params.value))
          if (method === 'setValue' && params.elementId === '2') d.tree = d.tree.replace('"old@example.com"', JSON.stringify(params.value))
          if (method === 'invoke' && params.elementId === '3') d.tree = d.tree.replace('"Notify" = "0"', '"Notify" = "1"')
          return { dispatched: true }
        }
      }
    },
  }
  return d
}

async function one(deferEdits) {
  const d = fixture(deferEdits)
  d.plan = async function* plan() {
    yield output('fill Name = Ada\n')
    yield output('fill Email = ada@example.com\n')
    yield output('check Notify\n')
    yield output('find Save\n')
    yield finish
  }
  const result = await run({
    op: 'task', app: 'Fixture', windowId: 'main', mode: 'background',
    goal: 'update contact details', timeoutMs: 2,
  }, d, new AbortController().signal)
  return {
    input: 'fill Name=Ada; fill Email=ada@example.com; check Notify; find Save',
    policy: deferEdits ? 'batched' : 'stepwise',
    deferEdits,
    status: result.status,
    reads: result.metrics.reads,
    getStateCalls: d.calls.filter(c => c.method === 'getState').length,
    dispatched: result.metrics.dispatched,
    setValues: d.calls.filter(c => c.method === 'setValue').map(c => c.params.value),
    invokedIds: d.calls.filter(c => c.method === 'invoke').map(c => c.params.elementId),
    notifyChecked: d.tree.includes('"Notify" = "1"'),
    traceOps: result.trace.map(t => t.op),
  }
}

const records = []
for (let round = 1; round <= 3; round++) {
  for (const deferEdits of [false, true]) {
    const record = await one(deferEdits)
    records.push({ round, ...record })
    if (record.status !== 'dispatched' || record.dispatched !== 4) throw new Error('unexpected task result')
  }
}

const stepwise = records.filter(r => r.policy === 'stepwise').map(r => r.reads)
const batched = records.filter(r => r.policy === 'batched').map(r => r.reads)
if (stepwise.join(',') !== '5,5,5' || batched.join(',') !== '3,3,3') throw new Error('unexpected read counts')

console.log(JSON.stringify({
  date: '2026-12-22',
  kind: 'deterministic mock; not a timing benchmark',
  notes: 'Same fixture and same src/runtime/run.js; only driver.deferEdits differs. A getState call updates no real UI.',
  records,
  summary: { stepwiseReads: stepwise, batchedReads: batched },
}, null, 2))
