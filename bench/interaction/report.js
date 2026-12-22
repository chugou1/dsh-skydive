import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { groupOrder, tasks, tools } from '../online/interaction.js'
import { pairedTiming } from '../office/pairs.js'

function median(series) {
  const sorted = series.filter(Number.isFinite).sort((a, b) => a - b)
  const n = sorted.length
  return n ? (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2 : null
}

function summarize(rows, groups) {
  return Object.fromEntries(groups.map(group => {
    const data = rows.filter(row => row.group === group)
    const count = test => data.filter(test).length
    const metrics = ['firstChangeMs', 'receiptMs', 'totalMs', 'tools', 'models']
    return [group, { trials: data.length, changed: count(r => r.firstChangeMs !== null),
      receipts: count(r => r.receiptMs !== null), successes: count(r => r.success),
      falseDone: count(r => r.claimed && !r.correct), mistakes: count(r => r.mistakes > 0),
      median: Object.fromEntries(metrics.map(k => [k, median(data.map(r => r[k]))])) }]
  }))
}

export function interactionReport(log) {
  const records = key => log.split('\n').filter(s => s.startsWith(key + ' ')).map(s => JSON.parse(s.slice(key.length)))
  const routes = records('ROUTE')
  assert.equal(routes.length, 1)
  const [route] = routes
  assert.equal(route.suite, 'interaction')
  assert.ok(Number.isInteger(route.repetitions) && route.repetitions > 0 && route.repetitions <= 5)
  const groups = Object.keys(tools)
  const rows = records('INTERACTION')
  assert.equal(rows.length, route.repetitions * tasks.length * groups.length, 'Incomplete run')
  const blocks = []
  for (let i = 0; i < route.repetitions; i++) {
    for (const [j, task] of tasks.entries()) {
      const block = rows.slice(blocks.length * groups.length, (blocks.length + 1) * groups.length)
      assert.deepEqual(block.map(r => r.group), groupOrder(i, j))
      for (const r of block) {
        assert.equal(r.task, task)
        assert.equal(r.pair, i + 1)
        for (const key of ['totalMs', 'tools', 'models', 'errors', 'events', 'attempts', 'mistakes']) {
          assert.ok(Number.isInteger(r[key]) && r[key] >= 0, key)
        }
        for (const k of ['correct', 'success', 'claimed']) assert.equal(typeof r[k], 'boolean')
        // The app is polled every 30 ms, with a 75 ms grace period after agent completion.
        for (const ms of [r.firstChangeMs, r.receiptMs]) {
          assert.ok(ms === null || (Number.isInteger(ms) && ms >= 0 && ms <= r.totalMs + 75))
        }
        if (r.receiptMs !== null) assert.ok(r.firstChangeMs !== null && r.firstChangeMs <= r.receiptMs)
        if (r.correct) assert.notEqual(r.receiptMs, null)
        if (r.success) assert.ok(r.correct && r.tools > 0 && r.attempts === 1 && !r.mistakes && r.end === 'completed')
      }
      blocks.push(block)
    }
  }
  const matched = selected => summarize(blocks.filter(block =>
    block.every(row => !selected.includes(row.group) || row.success)).flat(), selected)
  const comparisons = Object.fromEntries(['builtin', 'elements'].map(group =>
    [group, Object.fromEntries(['firstChangeMs', 'receiptMs', 'totalMs'].map(key =>
      [key, pairedTiming(rows, group, 'flow', key)]))]))
  return { route, all: summarize(rows, groups), matched: matched(groups), comparisons,
    vsBuiltin: matched(['builtin', 'flow']), vsElements: matched(['elements', 'flow']), rows }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(interactionReport(readFileSync(0, 'utf8')), null, 2))
}
