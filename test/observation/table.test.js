import test from 'node:test'
import assert from 'node:assert/strict'
import { checkRename, evaluateTable, parseTable, renameIndex, validateTable } from '../../src/observation/table.js'

test('parseTable requires one unambiguous uniform table with a unique header', () => {
  assert.deepEqual(
    parseTable(['Report', 'Name | Owner', 'Ada | Eng', 'Lin | Ops']),
    { columns: ['Name', 'Owner'], rows: [['Ada', 'Eng'], ['Lin', 'Ops']] },
  )
  assert.deepEqual(parseTable(['A ; B', '1 ; 2']), { columns: ['A', 'B'], rows: [['1', '2']] })
  assert.equal(parseTable(['a | b']), undefined)
  assert.equal(parseTable(['A | B', '1 | 2', '3']), undefined)
  assert.equal(parseTable(['A | A', '1 | 2']), undefined)
})

test('renameIndex accepts only unique before/after pairs and checkRename vetoes another row', () => {
  const table = { columns: ['ID', 'Old Name', 'New Name'],
    rows: [['1', 'Alpha', 'Beta'], ['2', 'Gamma', 'Delta']] }
  const index = renameIndex(table)
  const request = { op: 'apply', mode: 'background', items: [
    { menu: 'Gamma', fields: [['New Name', 'Beta']], until: 'Beta' },
  ] }
  assert.throws(() => checkRename(index, request), /Row mismatch in item 1/)
  assert.doesNotThrow(() => checkRename(index, { ...request,
    items: [{ menu: 'Alpha', fields: [['New Name', 'Beta']], until: 'Beta' }] }))
  assert.doesNotThrow(() => checkRename(index, { ...request, mode: 'preview' }))
  assert.doesNotThrow(() => checkRename(index, { ...request, frame: 'prior' }))
  assert.equal(renameIndex({ columns: ['Name', 'Name'], rows: [['a', 'b']] }), undefined)
  assert.equal(renameIndex({ columns: ['Old', 'New'], rows: [['a', 'b'], ['a', 'c']] }), undefined)
})

test('evaluateTable applies latest, where, subtract, above and sort with exact decimal sums', () => {
  const table = {
    columns: ['Key', 'Version', 'Before', 'After'],
    rows: [
      ['lyra', '1', '12.50', '10.25'],
      ['lyra', '2', '9.00', '1.00'],
      ['vega', '1', '4.50', '5.00'],
    ],
  }
  const result = evaluateTable(table, {
    latest: ['Key', 'Version'], where: [['Key', 'lyra']],
    subtract: ['Before', 'After', 'delta'], above: ['delta', '1'], sort: ['delta', 'desc'],
  })
  assert.equal(result.sourceCount, 3)
  assert.equal(result.retained, 2)
  assert.equal(result.count, 1)
  assert.deepEqual(result.columns, ['Key', 'Version', 'Before', 'After', 'delta'])
  assert.deepEqual(result.rows, [['lyra', '2', '9.00', '1.00', '8']])
  assert.deepEqual(result.sums, { Version: '2', Before: '9', After: '1', delta: '8' })
  assert.throws(() => validateTable({ sort: ['delta', 'up'] }), /asc or desc/)
  assert.throws(() => evaluateTable(table, { where: [['Nope', 'lyra']] }), /Unknown table column/)
})

test('evaluateTable rejects ambiguous latest versions and non-decimal numeric inputs', () => {
  const tied = { columns: ['Key', 'Version'], rows: [['a', '1'], ['a', '1.0']] }
  assert.throws(() => evaluateTable(tied, { latest: ['Key', 'Version'] }), /Ambiguous highest version/)
  const money = { columns: ['Key', 'Total'], rows: [['a', '$1']] }
  assert.throws(() => evaluateTable(money, { sort: ['Total', 'asc'] }), /plain decimals/)
})
