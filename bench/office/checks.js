import assert from 'node:assert/strict'

// A selection response sent no input. Only retry against one visible
// title known to belong to this fixture, never against the first window.
export function bindWindows(spec, send) {
  const bound = new Map()
  return async (side, args) => {
    const id = bound.get(side)
    const result = await send(side, id ? { ...args, windowId: id } : args)
    if (result.status !== 'select-window') {
      if (result.windowId) bound.set(side, result.windowId)
      return result
    }
    assert.equal(result.metrics.dispatched, 0)
    const part = spec[side]
    const title = part.task === 'bookmarks' ? '书签' : part.documentName + '.odt'
    const matches = result.windows.filter(w => w.isOnScreen &&
      (w.title === title || w.title?.startsWith(title + ' - ')))
    assert.equal(matches.length, 1, 'Need one visible fixture window')
    const windowId = matches[0].windowId
    assert.ok(windowId)
    bound.set(side, windowId)
    return send(side, { ...args, windowId })
  }
}

// Deterministic integration checks for the host, separate from model trials.
// Read every value through the plugin. The expected files are available only
// to the host's independent grader.
export async function checkWorkflow(task, goal, run) {
  const observe = (side, table) => run(side, { op: 'observe', ...(table && { table }) })
  const apply = (side, options) => run(side, { op: 'apply', mode: 'background', ...options })
  if (task === 'rollout') {
    const wave = /Wave 为 (\w+)/.exec(goal)?.[1]
    assert.ok(wave)
    const { table } = await observe('source', { where: [['Wave', wave], ['Status', 'READY']] })
    assert.deepEqual(table.columns, ['Wave', 'Status', 'Old', 'New', 'URL'])
    const items = table.rows.map(([, , menu, name, url]) => ({
      menu, fields: [['名称', name], ['网址', url]], until: name,
    }))
    const result = await apply('destination', { items, path: ['修改'], submit: '保存' })
    assert.equal(result.status, 'matched')
    assert.deepEqual(result.completed.map(item => item.menu), items.map(item => item.menu))
    return
  }

  const { paragraphs } = await observe('destination')
  let revised
  if (task === 'ledger') {
    const region = /^Settlement (\w+)$/.exec(paragraphs[0])?.[1]
    assert.ok(region)
    const { table } = await observe('source', {
      latest: ['ID', 'Rev'], where: [['Region', region], ['Status', 'OK']],
      subtract: ['Gross', 'Refund', 'Net'], above: ['Net', '0'], sort: ['Net', 'desc'],
    })
    const ids = table.rows.map(row => row[table.columns.indexOf('ID')])
    const values = { ...table.sums, IDs: ids.join(', '), Count: table.count, Largest: ids[0] }
    revised = paragraphs.map(line => line.replace(/^(\w+): \?$/, (_, name) => name + ': ' + values[name]))
  } else {
    assert.equal(task, 'audit')
    const pattern = /^(.+) \| expected (\d+) \| actual \? \| \?$/
    const items = paragraphs.flatMap(line => pattern.test(line) ? [{ menu: pattern.exec(line)[1] }] : [])
    const result = await apply('source', { items, path: ['修改'], read: ['网址'], submit: '取消' })
    assert.equal(result.status, 'matched')
    const actual = new Map(result.completed.map(({ menu, collected }) =>
      [menu, new URL(collected[0][1]).pathname.split('/').at(-1)]))
    let mistakes = 0
    revised = paragraphs.map(line => line.replace(pattern, (_, menu, expected) => {
      const id = actual.get(menu)
      assert.match(id, /^\d+$/)
      if (id !== expected) mistakes++
      return menu + ' | expected ' + expected + ' | actual ' + id + ' | ' + (id === expected ? 'OK' : 'DIFF')
    })).map(line => line.replace(/^Mismatches: \?$/, 'Mismatches: ' + mistakes))
  }
  const saved = await apply('destination', { replacements: [[paragraphs.join('\n'), revised.join('\n')]] })
  assert.equal(saved.saveReadback, 'unchanged-after-shortcut')
  assert.deepEqual(saved.paragraphs, revised)
}
