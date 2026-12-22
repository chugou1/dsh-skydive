import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { suites } from './cases.js'

export function score(row, { correct, attempts, mistakes }) {
  const assigned = row.group === 'flow' ? 'cua_flow' : 'cua_run_code'
  const adherent = row.tools.length > 0 && row.tools.every(t => t === assigned)
  return { correct, attempts, mistakes, adherent,
    success: !row.interruption && correct && attempts === (row.requiredSaves ?? 1) && !mistakes && adherent && row.end === 'completed' }
}

function timing(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  const n = sorted.length
  return { n, median: n ? (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2 : null,
    p90: sorted[Math.ceil(.9 * n) - 1] ?? null }
}

function counts(rows, key) {
  const entries = new Map()
  for (const row of rows) for (const value of row[key] ?? []) entries.set(value, (entries.get(value) ?? 0) + 1)
  return Object.fromEntries(entries)
}

export function summarize(rows) {
  const hasOps = rows.some(r => Array.isArray(r.ops))
  return Object.fromEntries(['builtin', 'flow'].map(group => {
    const data = rows.filter(r => r.group === group)
    const count = fn => data.filter(fn).length
    return [group, { trials: data.length, successes: count(r => r.success),
      verified: count(r => r.success && r.verified && r.claimed),
      falseDone: count(r => r.claimed && !r.correct), mistakes: count(r => r.mistakes),
      firstMs: timing(data.map(r => r.firstMs)), totalMs: timing(data.map(r => r.totalMs)),
      tools: timing(data.map(r => r.tools.length)), models: timing(data.map(r => r.models)),
      ...(hasOps ? { ops: counts(data, 'ops'), plans: timing(data.map(r => r.plans)) } : {}),
      ...(data.some(r => r.requiredSaves !== undefined) ? { disk: {
        correct: count(r => r.correct), completed: data.reduce((n, r) => n + r.completed, 0),
        required: data.reduce((n, r) => n + r.required, 0),
        sourceChanged: count(r => !r.sourceIntact), otherItemsChanged: count(r => !r.preserved),
      } } : {}),
      ...(data.some(r => r.interruption) ? { interruptions: count(r => r.interruption) } : {}),
      ...(data.some(r => r.workflows) ? { workflows: counts(data, 'workflows') } : {}),
      ...(data.some(r => Number.isInteger(r.pointerEvents)) ? {
        pointerEvents: data.reduce((n, r) => n + (r.pointerEvents ?? 0), 0),
      } : {}),
      ...(data.some(r => r.actionModes) ? { actionModes: counts(data, 'actionModes') } : {}) }]
  }))
}

export function report(log) {
  const records = key => log.split('\n').filter(s => s.startsWith(key + ' ')).map(s => JSON.parse(s.slice(key.length)))
  const routes = records('ROUTE')
  assert.equal(routes.length, 1)
  const [route] = routes
  const tasks = route.tasks ?? suites[route.suite ?? 'stream']
  assert.ok(Array.isArray(tasks) && tasks.length > 0, 'Missing suite tasks')
  const groups = route.groups ?? ['builtin', 'flow']
  assert.ok(Array.isArray(groups) && groups.length > 0 && groups.every(group => ['builtin', 'flow'].includes(group)),
    'Invalid run groups')
  assert.equal(new Set(groups).size, groups.length, 'Duplicate run groups')
  const rows = records('TRIAL')
  const paired = []
  const pairedCorrect = []
  assert.equal(rows.length, route.repetitions * tasks.length * groups.length, 'Incomplete run')
  for (let i = 1; i <= route.repetitions; i++) {
    for (const task of tasks) {
      const pair = rows.filter(r => r.pair === i && r.task === task)
      assert.deepEqual(pair.map(r => r.group).sort(), [...groups].sort())
      if (pair.every(r => r.correct && !r.interruption)) pairedCorrect.push(...pair)
      if (groups.length === 2 && pair.every(r => r.success)) paired.push(...pair)
    }
  }
  return { route, all: summarize(rows), pairedSuccess: summarize(paired),
    ...(route.suite === 'office' && groups.length === 2 ? { pairedCorrect: summarize(pairedCorrect) } : {}),
    byTask: Object.fromEntries(tasks.map(t => [t, summarize(rows.filter(r => r.task === t))])), rows }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(report(readFileSync(0, 'utf8')), null, 2))
}
