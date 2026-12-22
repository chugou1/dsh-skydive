import assert from 'node:assert/strict'
import test from 'node:test'
import { grade, officeCase, request, tasks } from '../bench/office/tasks.js'
import { timeline } from '../bench/office/record.js'
import { guard } from '../bench/office/host.js'
import { report, score } from '../bench/online/report.js'

test('the office recorder uses the most recent opening frame and excludes post-reply changes', () => {
  const events = [41, 98, 136, 173, 177].map((at, file) => ({ at, file }))
  assert.deepEqual(timeline(events, 100, 73), [
    { ms: 0, file: 1 }, { ms: 36, file: 2 }, { ms: 73, file: 3 },
  ])
  assert.throws(() => timeline([], 100, 73), /opening frame/)
  assert.throws(() => timeline(events.slice(2), 100, 73), /opening frame/)
})

test('latest revisions win before filters and each region requires a different ranking', () => {
  for (const [i, expected] of [
    ['IDs: R16, R18, R25, R27', 'Count: 4', 'Gross: 2515', 'Refund: 135', 'Net: 2380', 'Largest: R16'],
    ['IDs: R56, R47, R49, R58', 'Count: 4', 'Gross: 2728', 'Refund: 135', 'Net: 2593', 'Largest: R56'],
  ].entries()) assert.deepEqual(officeCase('ledger', i).destination.expected.slice(2, 8), expected)
  assert.ok(officeCase('audit', 0).destination.expected.includes('Mismatches: 1'))
  assert.ok(officeCase('audit', 1).destination.expected.includes('Mismatches: 2'))
})

test('both arms get identical business goals, with no computed answers or action plan', () => {
  for (const task of tasks) {
    const spec = officeCase(task, 0)
    const prompt = group => request(spec, { source: { selector: '111' }, destination: { selector: '222' } }, group)
    const flow = prompt('flow')
    assert.equal(flow.replace('cua_flow', 'cua_run_code'), prompt('builtin'))
    assert.doesNotMatch(flow, /2380|Release 410|actual 381|example.invalid|apply|mode=|observe|rounds/)
  }
})

test('independent verification detects partial edits, collateral changes and source corruption', () => {
  for (const task of tasks) for (let i = 0; i < 4; i++) {
    const spec = officeCase(task, i)
    const contents = data => data.original ?? data.bookmarks.map((x, id) => ({ id, root: 'bar', ...x }))
    const initial = { source: contents(spec.source), destination: contents(spec.destination) }
    const final = { source: structuredClone(initial.source), destination: spec.destination.expected.map((x, id) =>
      typeof x === 'string' ? x : { id, root: 'bar', ...x }) }
    const verdict = grade(spec, initial, final)
    assert.equal(verdict.correct, true)
    assert.equal(verdict.required, { rollout: 3, ledger: 6, audit: 4 }[task])
    assert.equal(grade(spec, initial, initial).completed, 0)
    final.source.pop()
    assert.equal(grade(spec, initial, final).correct, false)
    final.source = initial.source
    final.destination.pop()
    assert.equal(grade(spec, initial, final).correct, false)
  }
})

test('three approved bookmarks require three saves and intact identity, order and URLs', () => {
  const spec = officeCase('rollout', 0)
  const initial = { source: ['sample'], destination: spec.destination.bookmarks.map((x, id) => ({ id, ...x })) }
  const final = { source: ['sample'], destination: spec.destination.expected.map((x, id) => ({ id, ...x })) }
  final.destination[0].url = initial.destination[0].url
  assert.equal(grade(spec, initial, final).completed, 2)
  final.destination[1].name = 'Wrong'
  assert.equal(grade(spec, initial, final).preserved, false)
  const row = { group: 'flow', tools: ['cua_flow'], end: 'completed', requiredSaves: 3 }
  for (const attempts of [1, 2, 3, 4]) {
    assert.equal(score(row, { correct: true, attempts, mistakes: 0 }).success, attempts === 3)
  }
})

test('only the designated Writer destination can receive input, even after switching handles', () => {
  for (const group of ['flow', 'builtin']) {
    const t = { agent: {}, spec: officeCase('ledger', 0), row: { group }, saves: 0,
      selectors: new Map([['111', 'source'], ['222', 'destination']]),
      handles: new Map([['a', 'source'], ['b', 'destination']]),
      states: new Map([['a', { windowId: '11' }], ['b', { windowId: '22' }]]) }
    const send = (method, params) => guard({ name: 'cua', arguments: { method, params }, agent: t.agent }, t)
    const key = { key: 's', modifiers: ['command'] }
    assert.equal(send('getApp', { selector: '111' }), undefined)
    assert.ok(send('getApp', { selector: 'other' }))
    assert.ok(send('listApps', {}))
    assert.ok(send('pressKey', { ...key, appHandle: 'a' }))
    assert.ok(send('pressKey', { ...key, appHandle: 'b', windowId: '11' }))
    assert.ok(send('pressKey', { ...key, appHandle: 'b', useSystemInput: true }))
    assert.equal(send('pressKey', { ...key, appHandle: 'b' }), undefined)
    assert.equal(t.saves, 1)
  }
})

test('workflow trials disclose matching UI labels and no task answers to either tool', () => {
  const apps = { source: { selector: '111' }, destination: { selector: '222' } }
  for (const task of tasks) {
    const spec = officeCase(task, 0)
    for (const group of ['builtin', 'flow']) {
      const guided = request(spec, apps, group, true)
      const natural = request(spec, apps, group)
      assert.ok(guided.includes(spec.goal))
      assert.ok(!natural.includes('AXPopUpButton'))
      assert.equal(guided.includes('AXPopUpButton'), task !== 'ledger')
      assert.equal(guided.includes('修改(E)'), task !== 'ledger')
      assert.equal(guided.includes('items'), task !== 'ledger' && group === 'flow')
      assert.equal(guided.includes('getAccessibilityTree'), group === 'builtin')
      assert.doesNotMatch(guided, /2380|R16|Release 410|actual 381|example.invalid|Atlas 121|\[52\]/)
    }
  }
})

test('paired disk correctness stays distinct from finishing under the tool budget', () => {
  const lines = ['ROUTE ' + JSON.stringify({ suite: 'office', tasks: ['rollout'], repetitions: 3 })]
  for (const pair of [1, 2, 3]) for (const group of ['builtin', 'flow']) {
    const correct = group === 'flow' || pair !== 2
    const row = { task: 'rollout', group, pair, correct, end: group === 'builtin' ? 'aborted' : 'completed',
      tools: [group === 'flow' ? 'cua_flow' : 'cua_run_code'], totalMs: pair * 100, firstMs: 10, requiredSaves: 3,
      sourceIntact: true, preserved: true, completed: correct ? 3 : 2, required: 3 }
    if (group === 'builtin' && pair === 3) row.interruption = 'locked'
    lines.push('TRIAL ' + JSON.stringify({ ...row, ...score(row, { correct, attempts: 3, mistakes: 0 }) }))
  }
  const result = report(lines.join('\n'))
  assert.equal(result.pairedSuccess.flow.trials, 0)
  assert.equal(result.pairedCorrect.flow.trials, 1)
  assert.equal(result.pairedCorrect.builtin.totalMs.median, 100)
  assert.deepEqual(result.all.builtin.disk, { correct: 2, completed: 8, required: 9, sourceChanged: 0, otherItemsChanged: 0 })
})

test('desktop checks produce correct requests from observations alone on four variants of each task', async () => {
  const { checkWorkflow } = await import('../bench/office/checks.js')
  const { evaluateTable, parseTable } = await import('../src/table.js')
  const { compile } = await import('../src/workflow.js')
  const { validate } = await import('../src/run.js')
  for (const task of tasks) for (let i = 0; i < 4; i++) {
    const { source, destination, goal } = officeCase(task, i)
    let writes = 0
    await checkWorkflow(task, goal, async (side, args) => {
      validate(compile({ app: 'Demo', ...args }))
      if (args.op === 'observe') {
        if (side === 'source') return { table: evaluateTable(parseTable(source.original), args.table) }
        return { paragraphs: destination.original }
      }
      if (side === 'source') {
        assert.ok(args.read)
        return { status: 'matched', completed: args.items.map(({ menu }) =>
          ({ menu, collected: [['网址', source.bookmarks.find(b => b.name === menu).url]] })) }
      }
      writes++
      if (task === 'rollout') {
        const changed = destination.bookmarks.map(row => {
          const item = args.items.find(x => x.menu === row.name)
          return item ? { name: item.fields[0][1], url: item.fields[1][1] } : row
        })
        assert.deepEqual(changed, destination.expected)
        return { status: 'matched', completed: args.items }
      }
      const [[before, after]] = args.replacements
      assert.equal(before, destination.original.join('\n'))
      assert.equal(after, destination.expected.join('\n'))
      return { paragraphs: after.split('\n'), saveReadback: 'unchanged-after-shortcut' }
    })
    assert.equal(writes, 1)
  }
})

test('direct checks only resolve an unambiguous visible fixture after a zero-input selection', async () => {
  const { bindWindows } = await import('../bench/office/checks.js')
  const window = { windowId: '42', title: '书签', isOnScreen: true }
  for (const mode of ['unique', 'ambiguous', 'missing', 'sent']) {
    const windows = [{ ...window, windowId: 'hidden', isOnScreen: false }, { ...window, title: 'Other' }]
    if (mode !== 'missing') windows.push(window)
    if (mode === 'ambiguous') windows.push({ ...window, windowId: 'duplicate' })
    const calls = []
    const send = bindWindows(officeCase('audit', 0), async (_, args) => {
      calls.push(args.windowId)
      if (args.windowId) return { status: 'matched' }
      return { status: 'select-window', windows, metrics: { dispatched: mode === 'sent' ? 1 : 0 } }
    })
    if (mode === 'unique') {
      await send('source', { op: 'apply' })
      await send('source', { op: 'observe' })
      assert.deepEqual(calls, [undefined, '42', '42'])
    } else {
      await assert.rejects(send('source', { op: 'apply' }))
      assert.deepEqual(calls, [undefined])
    }
  }
})

test('paired timing excludes early failures and takes differences before aggregating', async () => {
  const { pairedTiming } = await import('../bench/office/pairs.js')
  const pair = (i, a, b, success = true) => ['builtin', 'flow'].map((group, j) =>
    ({ task: 'audit', pair: i, group, totalMs: j ? b : a, success: j ? success : true }))
  const failed = pair(4, 50, 1, false)
  const rows = [...pair(1, 20, 24), ...pair(2, 30, 15), ...pair(3, 10, 12), ...failed]
  assert.equal(pairedTiming(failed).medianDeltaMs, null)
  const result = pairedTiming(rows)
  assert.equal(result.faster, 1)
  assert.equal(result.bothPassed, 3)
  assert.equal(result.medianDeltaMs, 2)
  assert.throws(() => pairedTiming(rows.slice(1)), /Incomplete pair/)
  assert.throws(() => pairedTiming([...rows, ...failed]), /Duplicate observation/)
})

test('unused office variants preserve independent answers and do not repeat the original fixtures', () => {
  for (const task of tasks) {
    const specs = [0, 1, 2, 3].map(i => officeCase(task, i))
    for (const spec of specs.slice(2)) {
      assert.ok(spec.destination.expected.some((entry, i) =>
        specs.slice(0, 2).every(other => JSON.stringify(entry) !== JSON.stringify(other.destination.expected[i]))))
    }
  }
})
