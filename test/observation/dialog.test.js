import assert from 'node:assert/strict'
import test from 'node:test'
import { dialogHint } from '../../src/observation/dialog.js'
import { compile } from '../../src/planner/workflow.js'
import { validate } from '../../src/runtime/run.js'

const menu = '- [12] AXMenuItem focused expanded=false "修改(E)" actions=["Cancel"]'
const form = ['- [3] AXTextField "Search" = "unused"', '- [9] AXGroup subrole=AXApplicationDialog "Edit"',
  '  - [17] AXTextField valueWritable=true "Label" = "private"', '  - [18] AXTextField "Reference" = "secret"',
  '  - [26] AXButton expanded=false "取消"', '  - [29] AXButton "保存"', '- [31] AXTextField "Elsewhere" = "unused"'].join('\n')
const list = '- [1] AXRow "Confidential"\n- [2] AXPopUpButton "Confidential actions"'
const args = { app: 'Fixture', mode: 'background' }
const frame = { status: 'dispatched', windowId: 'one', metrics: { dispatched: 1 } }
const start = dialogHint(undefined, args, { ...frame, tree: menu })
const open = { ...args, plan: 'click 12' }
const inDialog = dialogHint(start, open, { ...frame, tree: form })
const cancel = { ...args, plan: 'invoke 26\nrefresh' }

test('one observed edit and cancel gives a read-only batch example with no values or targets', () => {
  const hint = dialogHint(inDialog, cancel, { ...frame, tree: list })
  assert.deepEqual(hint.show.read, ['Label', 'Reference'])
  assert.deepEqual(hint.show.path, ['修改'])
  assert.equal(hint.show.submit, '取消')
  assert.doesNotMatch(JSON.stringify([start, inDialog, hint]), /private|secret|unused|Confidential|保存/)
  validate(compile({ app: 'Fixture', ...hint.show }))
})

test('no cross-window, stale or ambiguous suggestions, including a save in place of cancel', () => {
  for (const change of [{ incomplete: true }, { compact: true }, { status: 'preview' }, { windowId: 'two' },
    { metrics: { dispatched: 2 } }, { tree: form + '\n- [21] AXDialog "Extra"' }, { tree: form.replace('Label', 'Reference') }]) {
    assert.equal(dialogHint(start, open, { ...frame, tree: form, ...change }), undefined)
  }
  for (const change of [{ mode: 'preview' }, { query: 'a' }, { app: 'Other' }, { plan: 'click 29' }]) {
    assert.equal(dialogHint(inDialog, { ...cancel, ...change }, { ...frame, tree: list }), undefined)
  }
  for (const tree of [menu + '\n' + menu, menu.replace('修改', 'Remove'), menu.replace('focused', 'disabled')]) {
    assert.equal(dialogHint(undefined, args, { ...frame, tree }), undefined)
  }
})
