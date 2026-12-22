import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tasks } from './tasks.js'
import { extendedTasks } from './extended.js'

// Use relative media paths. No copying a user's screen contents into a report.
export function review(dir, task, pair = 1) {
  assert.ok([...tasks, ...extendedTasks].includes(task))
  assert.ok(Number.isInteger(pair) && pair >= 1 && pair <= 4)
  const sides = extendedTasks.includes(task) ? ['source', 'browser', 'destination'] : ['source', 'destination']
  const takes = ['builtin', 'flow'].map(group => {
    const folder = [task, pair, group].join('-')
    const data = JSON.parse(readFileSync(join(dir, folder, 'timeline.json'), 'utf8'))
    assert.equal(data.group, group)
    assert.equal(data.pair, pair)
    assert.equal(data.task, task)
    assert.ok(data.totalMs > 0 && Number.isSafeInteger(data.totalMs))
    const windows = {}
    for (const side of sides) {
      const frames = data.windows[side]
      assert.equal(frames[0].ms, 0)
      windows[side] = frames.map(({ ms, file }, i) => {
        assert.ok(Number.isSafeInteger(file) && file >= 0)
        assert.ok(Number.isSafeInteger(ms) && ms >= (frames[i - 1]?.ms ?? 0) && ms <= data.totalMs)
        return { ms, file: folder + '/' + side + '/' + file + '.jpg' }
      })
    }
    return { windows, task, group, totalMs: data.totalMs, firstMs: data.firstMs, success: data.success,
      completed: data.completed, required: data.required, locked: data.interruption === 'locked',
      limit: data.end === 'aborted' && data.tools.length > (extendedTasks.includes(task) ? 90 : 36),
      inputMs: data.interaction.inputMs, inputs: data.inputs }
  })
  const file = join(dir, task + '-' + pair + '.html')
  const template = readFileSync(new URL('./review.html', import.meta.url), 'utf8')
  writeFileSync(file, template.replace('/*TAKES*/', () => JSON.stringify(takes).replaceAll('<', '\\u003c')))
  return file
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error('Provide the take directory and the task name')
  console.log(review(resolve(process.argv[2]), process.argv[3], Number(process.argv[4] ?? 1)))
}
