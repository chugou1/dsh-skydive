import assert from 'node:assert/strict'
import test from 'node:test'
import { extendedCase, extendedRequest, extendedTasks } from '../bench/office/extended.js'
import { guard } from '../bench/office/host.js'
import { grade } from '../bench/office/tasks.js'

const apps = { source: { selector: '101' }, browser: { selector: '202' }, destination: { selector: '303' } }

test('long tasks require visible data from three processes and give both tools the same instructions', () => {
  for (const task of extendedTasks) for (let i = 0; i < 4; i++) {
    const spec = extendedCase(task, i)
    const prompt = group => extendedRequest(spec, apps, group)
    assert.equal(prompt('builtin').replace('cua_run_code', 'cua_flow'), prompt('flow'))
    assert.doesNotMatch(prompt('flow'), /Delta \d|Release \d|example.invalid|apply|windowId|observe|items/)
    const changes = spec.browser.expected.filter((item, j) => item.name !== spec.browser.bookmarks[j].name)
    assert.equal(changes.length, spec.requiredSaves - 1)
    const expected = spec.destination.expected
    assert.equal(expected.length, task === 'handover' ? 8 : 10)
    for (const item of expected.slice(2, -2)) {
      const [name, original, value] = item.split(' | ')
      const index = spec.browser.bookmarks.findIndex(b => b.name === name)
      assert.ok(index >= 0)
      assert.equal(spec.browser.bookmarks[index].url.split('/').at(-1), original)
      const row = spec.source.original.slice(2).find(r => r.split(' | ').includes(name)).split(' | ')
      if (task === 'handover') {
        assert.deepEqual(row.slice(0, 2), [i % 2 ? 'Green' : 'Blue', 'READY'])
        assert.equal(row[4].split('/').at(-1), value)
        assert.deepEqual(spec.browser.expected[index], { name: row[3], url: row[4] })
      } else {
        assert.equal(row[1], 'CHECK')
        assert.equal(value, original === row[2] ? 'OK' : 'DIFF')
      }
    }
    assert.equal(expected.at(-2), task === 'handover' ? 'Updated: 4' :
      'Mismatches: ' + expected.filter(r => r.endsWith('| DIFF')).length)
  }
})

test('the report and browser must both be correct, including protected rows and bookmark identity', () => {
  for (const task of extendedTasks) {
    const spec = extendedCase(task, 0)
    const entries = rows => rows.map((r, id) => ({ ...r, id: String(id), root: 'bookmark_bar' }))
    const before = { source: spec.source.original, browser: entries(spec.browser.bookmarks), destination: spec.destination.original }
    const after = { source: [...before.source], browser: entries(spec.browser.expected), destination: [...spec.destination.expected] }
    assert.equal(grade(spec, before, after).correct, true)
    assert.equal(grade(spec, before, after).required, task === 'handover' ? 9 : 7)
    assert.equal(grade(spec, before, { ...after, destination: before.destination }).correct, false)
    if (task === 'handover') assert.equal(grade(spec, before, { ...after, browser: before.browser }).completed, 5)
    after.browser[0].id = 'replaced'
    assert.equal(grade(spec, before, after).preserved, false)
    assert.equal(grade(spec, before, { ...after, source: [] }).sourceIntact, false)
  }
})

test('third process stays read-only in inventory and save counts remain separate', () => {
  for (const task of extendedTasks) {
    const spec = extendedCase(task, 0)
    const interaction = { saves: { browser: 0, destination: 0 } }
    const t = { spec, agent: {}, row: { group: 'builtin', interaction }, saves: 0,
      handles: new Map([['a', 'source'], ['b', 'browser'], ['c', 'destination']]),
      states: new Map([['a', {}], ['b', { snapshotId: 's', tree: '- [1] AXButton "保存"' }], ['c', {}]]) }
    const send = (method, params) => guard({ agent: t.agent, name: 'cua', arguments: { method, params } }, t)
    assert.ok(send('pressKey', { appHandle: 'a', key: 's', modifiers: ['command'] }))
    assert.equal(send('pressKey', { appHandle: 'c', key: 's', modifiers: ['command'] }), undefined)
    const save = send('invoke', { appHandle: 'b', elementId: '1', snapshotId: 's' })
    assert.equal(save === undefined, task === 'handover')
    assert.deepEqual(interaction.saves, { destination: 1, browser: Number(task === 'handover') })
  }
})
