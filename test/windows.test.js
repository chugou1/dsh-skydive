import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeRow, normalizeTree } from '../src/windows.js'
import { summarize } from '../src/surface.js'
import { visibleParagraphs } from '../src/paragraphs.js'
import { command } from '../src/commands.js'
import { describe, hasListItem } from '../src/controls.js'

const raw = [
  '- [42/723432] Window "Skydive Form Lab [saved]" patterns=["Transform", "Window"]',
  '  - [42/330030] Other automationId="330030"',
  '    - [42/1902524] Text "Name" automationId="1902524"',
  '    - [42/526454] Edit valueWritable=true selectionWritable=true "Name" = "Alice" automationId="NameBox" selection=[0,0] patterns=["Value", "Text"]',
  '    - [42/854430] CheckBox "Urgent" = "true" automationId="854430" patterns=["Toggle"]',
  '    - [42/264472] CheckBox "Notify" = "false" automationId="264472" patterns=["Toggle"]',
  '    - [42/5244750] Button "Save" automationId="5244750" patterns=["Invoke"]',
  '  - [4/723432/0] Other "TitleBar" automationId="TitleBar"',
  '    - [1/723432/472844459] MenuBar "System"',
  '      - [1/723432/472844459/0] MenuItem "System"',
].join('\n')

test('Windows UI Automation roles normalize to the engine AX dialect without changing IDs', () => {
  const normalized = normalizeTree(raw)
  const rows = normalized.split('\n')
  assert.match(rows[0], /\[42\/723432\] AXWindow "Skydive Form Lab \[saved\]"/)
  assert.match(rows[1], /\[42\/330030\] AXGroup automationId="330030"/)
  assert.match(rows[2], /\[42\/1902524\] AXStaticText "Name"/)
  assert.match(rows[3], /\[42\/526454\] AXTextField valueWritable=true/)
  assert.match(rows[4], /AXCheckBox "Urgent" = "1"/)
  assert.match(rows[5], /AXCheckBox "Notify" = "0"/)
  assert.match(rows[6], /AXButton "Save"/)
  assert.match(rows[7], /AXGroup "TitleBar"/)
  assert.match(rows[8], /AXMenuBar "System"/)
  assert.match(rows[9], /AXMenuItem "System"/)
  assert.equal(normalizeTree(normalized), normalized)
})

test('normalization preserves AX rows and literal text-field values', () => {
  const ax = '  - [42/1] AXTextField "Name" = "true"'
  assert.equal(normalizeRow(ax), ax)
  const literal = '  - [42/2] Edit valueWritable=true "Name" = "true"'
  assert.equal(normalizeRow(literal), '  - [42/2] AXTextField valueWritable=true "Name" = "true"')
  assert.equal(normalizeTree(''), '')
  assert.equal(normalizeTree(null), null)
})

test('Windows rows retain slash IDs and become actionable after summarization', () => {
  const view = summarize({
    appHandle: 'h', windowId: '723432', focusedWindowId: '723432', tree: raw,
    truncated: false, hasUnreadableElements: false,
    windows: [{ windowId: '723432', bounds: { x: 0, y: 0, width: 100, height: 100 } }],
  })
  assert.equal(view.incomplete, false)
  assert.equal(view.secureFocus, false)
  assert.equal(view.elements.get('42/526454').includes('"Alice"'), true)
  assert.equal(describe(view.elements.get('42/526454')).id, '42/526454')
  assert.equal(describe(view.elements.get('42/526454')).name, 'Name')
  assert.deepEqual(command('invoke 42/17061640/5'), { op: 'invoke', id: '42/17061640/5' })
  assert.deepEqual(command('click [42/17061640/5]'), { op: 'click', id: '42/17061640/5' })
})

test('Windows text areas remain readable as paragraphs with slash IDs', () => {
  const tree = normalizeTree([
    '- [42/1] Document valueWritable=true = "Alpha" selection=[0,5]',
    '- [42/2] Document valueWritable=true = "Beta" selection=[0,4]',
  ].join('\n'))
  assert.deepEqual(visibleParagraphs({ tree, incomplete: false, secureFocus: false }), ['Alpha', 'Beta'])
})

test('list-item detection accepts Windows tab and tree item roles', () => {
  assert.equal(hasListItem({ tree: '- [42/1] AXTabItem "Overview"' }, 'Overview'), true)
  assert.equal(hasListItem({ tree: '- [42/2] AXTreeItem "Documents"' }, 'Documents'), true)
  assert.equal(hasListItem({ tree: '- [42/3] AXButton "Overview"' }, 'Overview'), false)
})

test('generated UIA rows normalize to one stable AX dialect row without changing ID or title', () => {
  const roles = ['Window', 'Text', 'Edit', 'Document', 'Other', 'Pane', 'Header', 'Hyperlink',
    'PasswordBox', 'PopUpButton', 'Button', 'CheckBox', 'TabItem', 'TreeItem', 'CustomControl']
  for (let i = 0; i < roles.length; i++) {
    const id = `42/${i + 7}/nested-${i}`
    const title = `Field ${i} — untouched copy`
    const value = roles[i] === 'CheckBox' ? ` = "${i % 2 ? 'false' : 'true'}"` : ''
    const row = `- [${id}] ${roles[i]} "${title}"${value}`
    const once = normalizeRow(row)
    assert.equal(normalizeRow(once), once, once)
    assert.ok(once.startsWith(`- [${id}] AX`), once)
    assert.ok(once.includes(`"${title}"`), once)
    assert.ok(!/\] (?:Window|Text|Edit|Document|Other|Pane|Header|Hyperlink|PasswordBox|PopUpButton|Button|CheckBox|TabItem|TreeItem|CustomControl)(?=\s)/.test(once), once)
  }
})
