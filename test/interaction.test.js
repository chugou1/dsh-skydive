import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { trial } from '../bench/online/cases.js'
import { elementLines, groupOrder, interactionPrompt, tasks, tools } from '../bench/online/interaction.js'
import { interactionReport } from '../bench/interaction/report.js'

test('native fixture only accepts bounded element commands', () => {
  const valid = ['type #1 "Delta 37"', 'type #2 "A-B"', 'press #3']
  for (const lines of [[], valid]) assert.deepEqual(elementLines(lines), lines)
  for (const lines of [null, {}, 'press #1', [3], ['press #0'], ['type #1 "a" "b"'], ['--app'],
    ['press #1\npress #2'], ['type #1 "\n"'], ['press #1234'], Array(7).fill('press #1')]) {
    assert.throws(() => elementLines(lines))
  }
})

test('interaction prompts differ only by assigned tool and each tool goes first once per task', () => {
  for (const [j, task] of tasks.entries()) {
    const spec = trial(task, 1, 'interaction')
    const common = Object.keys(tools).map(group =>
      interactionPrompt(spec, 'fixture', group).replace(tools[group], 'TOOL'))
    assert.equal(new Set(common).size, 1)
    assert.deepEqual(new Set([0, 1, 2].map(i => groupOrder(i, j)[0])), new Set(Object.keys(tools)))
  }
})

test('interaction summary requires complete blocks and observed evidence for successful trials', () => {
  const route = { suite: 'interaction', repetitions: 1 }
  const rows = tasks.flatMap((task, j) => groupOrder(0, j).map(group => ({
    group, task, pair: 1, firstChangeMs: 18, receiptMs: 21, totalMs: 25, tools: 1, models: 2, events: 1,
    attempts: 1, mistakes: 0, errors: 0, claimed: true, end: 'completed', correct: true, success: true,
  })))
  const log = () => ['ROUTE ' + JSON.stringify(route), ...rows.map(row => 'INTERACTION ' + JSON.stringify(row))].join('\n')
  const report = () => interactionReport(log())
  assert.equal(report().matched.flow.trials, 3)
  rows[0].receiptMs = null
  assert.throws(report)
  Object.assign(rows[0], { correct: false, success: false, firstChangeMs: null })
  assert.equal(report().all.builtin.falseDone, 1)
  assert.equal(report().matched.flow.trials, 2)
  assert.equal(report().vsElements.flow.trials, 3)
  rows.pop()
  assert.throws(report, /Incomplete/)
})

test('all published interaction metrics reproduce from the 27 app observations', () => {
  const data = JSON.parse(readFileSync(new URL('../bench/interaction/result.json', import.meta.url)))
  const log = ['ROUTE ' + JSON.stringify(data.route), ...data.rows.map(r => 'INTERACTION ' + JSON.stringify(r))]
  assert.equal(data.rows.length, 27)
  assert.deepEqual(interactionReport(log.join('\n')), data)
})
