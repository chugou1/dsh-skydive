import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

function median(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const n = sorted.length
  return n ? (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2 : null
}

// A failed early exit must never win a speed comparison. Compare within
// each task and data variant before taking the median across those pairs.
export function pairedTiming(rows, baseline = 'builtin', candidate = 'flow', keyMs = 'totalMs') {
  assert.notEqual(baseline, candidate)
  const pairs = new Map()
  for (const row of rows) {
    if (![baseline, candidate].includes(row.group)) continue
    const key = row.task + '/' + row.pair
    if (!pairs.has(key)) pairs.set(key, new Map())
    const pair = pairs.get(key)
    assert.ok(!pair.has(row.group), 'Duplicate observation for ' + key)
    pair.set(row.group, row)
  }
  const delta = []
  for (const [key, pair] of pairs) {
    assert.equal(pair.size, 2, 'Incomplete pair for ' + key)
    const a = pair.get(baseline), b = pair.get(candidate)
    if (!a.success || !b.success) continue
    assert.ok(a[keyMs] > 0 && b[keyMs] > 0)
    delta.push({ key, ms: b[keyMs] - a[keyMs], percent: 100 * (b[keyMs] / a[keyMs] - 1) })
  }
  return { pairs: pairs.size, bothPassed: delta.length, faster: delta.filter(r => r.ms < 0).length,
    medianDeltaMs: median(delta.map(r => r.ms)), medianDeltaPercent: median(delta.map(r => r.percent)), delta }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(pairedTiming(JSON.parse(readFileSync(0, 'utf8')).rows), null, 2))
}
